import { NextResponse } from "next/server";
import { PDFDocument } from "pdf-lib";
import { imageSize } from "@/lib/cover-ai";
import { checkCoverSheet, checkEbookCover, editionSheet } from "@/lib/cover-check";
import { adminPb } from "@/lib/server/credits";
import { linkedBook } from "@/lib/server/cover-link-book";
import { slugify } from "@/lib/slug";
import type { Book, CoverStudio } from "@/lib/types";
import { parseSeriesLook } from "@/lib/series-look";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const EBOOK_MAX = 15 * 1024 * 1024;
const WRAP_MAX = 50 * 1024 * 1024;

/**
 * POST multipart, for Jollof Studio (Bearer APP_ACCESS_SECRET): a finished cover for a linked book.
 *   link     the cover link Desk signed
 *   edition  paperback | hardcover (which print file the wrap is)
 *   front    the front panel as a JPEG: becomes the ebook cover and the website cover
 *   wrap     the full sheet as a one-page PDF: becomes the paperback or hardcover cover PDF
 *   preview  a small JPEG of the whole wrap, shown on the Cover tab
 *   design   Studio's design id, and url, a link back to it
 *   look     the cover's look (layout, style, series settings), shared with the series' other books
 * Each file is checked the way KDP's uploader would check it before it is kept.
 */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Send the cover as a form." }, { status: 400 });
  const r = await linkedBook(req, String(form.get("link") ?? ""));
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: r.status });
  const { book } = r;
  const edition = form.get("edition") === "hardcover" ? "hardcover" : "paperback";
  const front = form.get("front");
  const wrap = form.get("wrap");
  if (!(front instanceof File) && !(wrap instanceof File)) return NextResponse.json({ error: "Nothing to send: add the front cover, the wrap, or both." }, { status: 400 });

  const admin = await adminPb();
  const results: { ebook?: ReturnType<typeof checkEbookCover>; wrap?: ReturnType<typeof checkCoverSheet> & { width: number; height: number; pages: number } } = {};
  const fd = new FormData();
  const name = slugify(book.title) || "cover";

  if (front instanceof File) {
    if (front.size > EBOOK_MAX) return NextResponse.json({ error: "The front cover is over 15 MB. Send it as a JPEG." }, { status: 413 });
    const bytes = new Uint8Array(await front.arrayBuffer());
    const size = imageSize(bytes);
    const check = checkEbookCover({ width: size?.width ?? 0, height: size?.height ?? 0, type: front.type, bytes: front.size });
    results.ebook = check;
    // a front that fails is left out, but a wrap sent with it is still kept
    if (!check.ok && !(wrap instanceof File)) return NextResponse.json({ error: `The ebook cover wasn't saved. ${check.problems.join(" ")}`, results }, { status: 422 });
    if (check.ok) fd.append("cover", new File([bytes as BlobPart], `${name}-cover.jpg`, { type: front.type || "image/jpeg" }));
  }

  if (wrap instanceof File) {
    if (wrap.size > WRAP_MAX) return NextResponse.json({ error: "The cover PDF is over 50 MB." }, { status: 413 });
    const bytes = new Uint8Array(await wrap.arrayBuffer());
    let pdf: PDFDocument;
    try {
      pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    } catch {
      return NextResponse.json({ error: "The cover PDF could not be read." }, { status: 422 });
    }
    if (pdf.getPageCount() === 0) return NextResponse.json({ error: "The cover PDF has no pages." }, { status: 422 });
    const first = pdf.getPage(0);
    const { width, height } = first.getSize();
    const chapters = await admin
      .collection("chapters")
      .getList(1, 1, { filter: admin.filter("book = {:b}", { b: book.id }), fields: "id" })
      .then((l) => l.totalItems)
      .catch(() => 0);
    const want = editionSheet(book, chapters, edition);
    const sheet = { width: width / 72, height: height / 72, pages: pdf.getPageCount(), bytes: wrap.size };
    const check = checkCoverSheet(sheet, { width: want.width, height: want.height, spine: want.spine, pageCount: want.pageCount }, edition);
    if (want.estimated) check.notes.push("The page count is an estimate until you build the print PDF on the Export tab; check the spine again then.");
    results.wrap = { ...check, width: sheet.width, height: sheet.height, pages: sheet.pages };
    // A wrong size is kept (it is still the writer's latest cover) and Publish shows what to fix.
    fd.append(edition === "hardcover" ? "cover_hardcover" : "cover_full", new File([bytes as BlobPart], `${name}-${edition}-cover.pdf`, { type: "application/pdf" }));
    const preview = form.get("preview");
    if (preview instanceof File && preview.size <= 5 * 1024 * 1024 && /^image\/(jpeg|png|webp)$/.test(preview.type)) {
      fd.append(edition === "hardcover" ? "cover_hardcover_preview" : "cover_full_preview", new File([new Uint8Array(await preview.arrayBuffer()) as BlobPart], `${name}-${edition}-preview.jpg`, { type: preview.type }));
    }
  }

  const now = new Date().toISOString();
  const prev = (book.cover_studio ?? {}) as CoverStudio;
  const design = String(form.get("design") ?? "").slice(0, 64);
  const url = String(form.get("url") ?? "");
  const entry = { ...(prev[edition] ?? {}), ...(design ? { design } : {}), ...(/^https:\/\//.test(url) ? { url: url.slice(0, 300) } : {}), sentAt: now };
  fd.append("cover_studio", JSON.stringify({ ...prev, [edition]: entry }));
  // the cover's look: kept on this book and every book in its series, so they open in it too
  const look = parseSeriesLook(form.get("look"));
  if (look) fd.append("cover_design", JSON.stringify({ ...((book.cover_design as object | null) ?? {}), look }));
  try {
    await admin.collection("books").update(book.id, fd);
  } catch (e) {
    return NextResponse.json({ error: `Jollof Pages couldn't save the cover: ${e instanceof Error ? e.message : String(e)}` }, { status: 500 });
  }
  if (look && book.series?.trim()) {
    const others = await admin
      .collection("books")
      .getFullList<Book>({ filter: admin.filter("owner = {:o} && series = {:s} && id != {:id}", { o: book.owner, s: book.series.trim(), id: book.id }), fields: "id,cover_design" })
      .catch(() => [] as Book[]);
    // a series look never stops the cover itself from saving
    await Promise.all(others.map((b) => admin.collection("books").update(b.id, { cover_design: { ...((b.cover_design as object | null) ?? {}), look } }).catch(() => undefined)));
  }
  return NextResponse.json({ ok: true, sentAt: now, results });
}
