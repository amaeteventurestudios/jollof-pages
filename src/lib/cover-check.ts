/**
 * Amazon-style checks for finished covers, the way KDP's uploader judges them.
 *
 * Ebook (Kindle): JPEG or TIFF, at least 625 x 1000 px, at most 10,000 px a side, under 50 MB,
 * ideally 1600 x 2560 (a 1.6 : 1 height to width). Desk also takes PNG and WebP for the website
 * and converts on export, so those pass with a note.
 * Paperback and hardcover: one PDF page whose size is the full sheet worked out from the trim,
 * page count and paper (see coverGeometry in kdp.ts), to within a hundredth of an inch or so.
 */

import { coverGeometry, estimatePages, type Binding, type CoverGeometry } from "./kdp";
import { bookFormat, printEdition, type Book } from "./types";

/** The page count a print edition's cover is sized for: the built PDF's, else an estimate from the words. */
export function editionPages(book: Pick<Book, "format" | "page_count" | "hardcover_page_count" | "word_count">, chapters: number, binding: Binding = "paperback"): { pages: number; estimated: boolean } {
  const f = bookFormat(book);
  const built = binding === "hardcover" ? book.hardcover_page_count : book.page_count;
  if (built) return { pages: built, estimated: false };
  const { trim } = printEdition(f, binding);
  return { pages: estimatePages(book.word_count || 0, trim, chapters, f.largePrint ? 16 : f.fontSize), estimated: true };
}

/** The full sheet KDP expects for a print edition as the book stands now. */
export function editionSheet(book: Pick<Book, "format" | "page_count" | "hardcover_page_count" | "word_count">, chapters: number, binding: Binding = "paperback"): CoverGeometry & { estimated: boolean } {
  const { pages, estimated } = editionPages(book, chapters, binding);
  const e = printEdition(bookFormat(book), binding);
  return { ...coverGeometry(e.trim, pages, e.paper, binding), estimated };
}

export interface CheckResult {
  ok: boolean;
  /** what stops KDP taking the file */
  problems: string[];
  /** fine, but worth knowing */
  notes: string[];
}

export const EBOOK_MIN = { width: 625, height: 1000 };
export const EBOOK_IDEAL = { width: 1600, height: 2560 };
export const EBOOK_MAX_SIDE = 10000;
export const COVER_MAX_BYTES = 50 * 1024 * 1024;
/** How far a cover PDF may be off KDP's size, in inches: about one printer's dot at 72 dpi. */
export const SHEET_TOLERANCE = 0.0125;

const fmt = (n: number) => `${+n.toFixed(3)}`;

export function checkEbookCover(img: { width: number; height: number; type?: string; bytes?: number }): CheckResult {
  const problems: string[] = [];
  const notes: string[] = [];
  if (!img.width || !img.height) return { ok: false, problems: ["The picture could not be read."], notes };
  if (img.width < EBOOK_MIN.width || img.height < EBOOK_MIN.height) problems.push(`It is ${img.width} x ${img.height} px; Amazon needs at least ${EBOOK_MIN.width} x ${EBOOK_MIN.height}.`);
  if (img.width > EBOOK_MAX_SIDE || img.height > EBOOK_MAX_SIDE) problems.push(`It is ${img.width} x ${img.height} px; Amazon takes at most ${EBOOK_MAX_SIDE} px a side.`);
  if (img.bytes && img.bytes > COVER_MAX_BYTES) problems.push("The file is over Amazon's 50 MB limit.");
  if (img.width > img.height) problems.push("It is wider than it is tall; an ebook cover is portrait.");
  const ratio = img.height / img.width;
  if (!problems.length && (ratio < 1.4 || ratio > 1.7)) notes.push(`Amazon's ideal shape is 1.6 : 1 (1600 x 2560); this one is ${ratio.toFixed(2)} : 1, so it shows with bands in some stores.`);
  if (!problems.length && img.height < EBOOK_IDEAL.height && img.height >= EBOOK_MIN.height) notes.push(`Amazon recommends 2560 px tall for sharp covers on large screens; this one is ${img.height}.`);
  if (img.type && !/jpe?g|tiff/i.test(img.type)) notes.push("Export gives Amazon a JPEG copy.");
  return { ok: problems.length === 0, problems, notes };
}

/** A paperback or hardcover cover PDF against the sheet KDP expects for the book as it is now. */
export function checkCoverSheet(pdf: { width: number; height: number; pages: number; bytes?: number }, want: { width: number; height: number; spine: number; pageCount: number }, edition = "paperback"): CheckResult {
  const problems: string[] = [];
  const notes: string[] = [];
  if (pdf.pages !== 1) problems.push(`The PDF has ${pdf.pages} pages; KDP wants the whole cover on one page.`);
  if (pdf.bytes && pdf.bytes > COVER_MAX_BYTES) problems.push("The file is over 50 MB, the most Desk keeps for a cover. Export it a little smaller.");
  const dw = pdf.width - want.width;
  const dh = pdf.height - want.height;
  if (Math.abs(dw) > SHEET_TOLERANCE || Math.abs(dh) > SHEET_TOLERANCE) {
    const pagesFor = Math.abs(dh) <= SHEET_TOLERANCE && Math.abs(dw) < 2 ? ` The difference is in the spine, so it was probably made for a different page count than ${want.pageCount}.` : "";
    problems.push(`The PDF is ${fmt(pdf.width)} x ${fmt(pdf.height)} in; for ${want.pageCount} pages this ${edition} needs ${fmt(want.width)} x ${fmt(want.height)} in (spine ${fmt(want.spine)} in).${pagesFor}`);
  }
  return { ok: problems.length === 0, problems, notes };
}
