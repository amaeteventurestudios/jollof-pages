import "server-only";
import { PB_URL, fileUrl } from "../pb";
import { creditsFor, generationFileName, type Quality, type Target } from "../cover-ai";
import { addLedger, adminPb, balance, isFree, withUserLock } from "./credits";
import { falConfigured, generateImages, mockImages, type GenerateInput } from "./fal";
import { generateWithOpenRouter } from "./openrouter-images";
import type { Book } from "../types";

/**
 * Makes AI cover pictures for one writer's book, charging their credits first and refunding what
 * fails. Desk's Cover tab and Jollof Studio (through a cover link) both come here, so there is one
 * balance and one picture history ("Your pictures") whichever app the writer is in.
 */

export interface CoverJob {
  writer: { id: string; email: string };
  book: Pick<Book, "id" | "title">;
  prompt: string;
  target: Target;
  quality: Quality;
  aspect: string;
  count: number;
  palette: { bg: string; fg: string; accent: string };
  /** a picture to match: a PocketBase file URL */
  referenceUrl?: string;
  /** a token that may read the reference (the writer's, or the superuser's) */
  readToken?: string;
  /** run on the writer's own OpenRouter key instead of credits */
  openrouter?: { key: string; model: string } | null;
  /** where the job came from, kept with the pictures */
  source?: "desk" | "studio";
}

export interface CoverPicture {
  id: string;
  url: string;
  thumb: string;
  width?: number;
  height?: number;
  target: Target;
  quality: Quality;
  mock: boolean;
  prompt: string;
  created: string;
}

export type CoverJobResult =
  | { ok: true; images: CoverPicture[]; credits: number; charged: number; test: boolean }
  | { ok: false; status: number; error: string; credits?: number; needCredits?: number };

/** Fetches a picture from this site's PocketBase and inlines it, so fal.ai never needs to reach the server. */
async function inlineReference(url: string, token: string): Promise<string | null> {
  if (!url.startsWith(PB_URL + "/api/files/")) return null;
  const internal = (process.env.POCKETBASE_INTERNAL_URL || PB_URL).replace(/\/$/, "");
  const res = await fetch(internal + url.slice(PB_URL.length), { headers: { Authorization: token } });
  if (!res.ok) return null;
  const type = res.headers.get("content-type") || "image/png";
  if (!/^image\/(png|jpeg|webp)/.test(type)) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 15 * 1024 * 1024) return null;
  return `data:${type};base64,${buf.toString("base64")}`;
}

export async function runCoverJob(job: CoverJob): Promise<CoverJobResult> {
  const { writer, book, prompt, target, quality, aspect, count, palette } = job;
  const openrouter = job.openrouter ?? null;
  const test = !openrouter && !falConfigured();
  const cost = openrouter || isFree(writer.email) ? 0 : creditsFor(quality, count);
  const admin = await adminPb();

  // charge first, under a per-writer lock, and refund if the model fails
  type Gen = { id: string; collectionId: string };
  let gens: Gen[];
  let charge: { id: string } | null = null;
  try {
    const started = await withUserLock(writer.id, async () => {
      const have = await balance(writer.id);
      if (have < cost) return { short: have };
      const created: Gen[] = [];
      for (let i = 0; i < count; i++) {
        created.push(
          await admin.collection("cover_generations").create<Gen>({
            owner: writer.id,
            book: book.id,
            prompt,
            target,
            quality,
            aspect,
            status: "running",
            credits: cost / count,
            mock: test,
          }),
        );
      }
      const where = job.source === "studio" ? " in Jollof Studio" : "";
      const row = cost ? await addLedger({ owner: writer.id, delta: -cost, reason: "generation", generation: created[0].id, note: `${count} ${quality} picture${count > 1 ? "s" : ""}${where}` }) : null;
      return { created, row };
    });
    if ("short" in started) {
      return { ok: false, status: 402, error: `This needs ${cost} credits and you have ${started.short}. Top up to keep going.`, needCredits: cost, credits: started.short };
    }
    gens = started.created;
    charge = started.row;
  } catch (e) {
    return { ok: false, status: 500, error: `Could not start: ${e instanceof Error ? e.message : String(e)}` };
  }

  const references: string[] = [];
  if (job.referenceUrl && job.readToken) {
    const ref = await inlineReference(job.referenceUrl, job.readToken).catch(() => null);
    if (ref) references.push(ref);
  }
  const input: GenerateInput = { prompt, aspect, quality, count, references };

  try {
    const out = openrouter ? await generateWithOpenRouter(input, openrouter.key, openrouter.model) : test ? mockImages(input, palette, book.title) : await generateImages(input);
    const saved = await Promise.all(
      gens.map(async (g, i): Promise<CoverPicture | null> => {
        const img = out.images[i];
        if (!img) {
          await admin.collection("cover_generations").update(g.id, { status: "failed", error: "The model returned fewer pictures than asked." });
          return null;
        }
        const ext = img.type.includes("svg") ? "svg" : img.type.includes("jpeg") ? "jpg" : img.type.includes("webp") ? "webp" : "png";
        const fd = new FormData();
        fd.append("image", new File([img.bytes as BlobPart], generationFileName(book.title, target, ext), { type: img.type }));
        fd.append("status", "done");
        fd.append("model", out.model);
        if (img.width) fd.append("width", String(img.width));
        if (img.height) fd.append("height", String(img.height));
        const rec = await admin.collection("cover_generations").update(g.id, fd);
        return { id: rec.id, url: fileUrl(rec, rec.image), thumb: fileUrl(rec, rec.image, img.type.includes("svg") ? undefined : "480x0"), width: img.width, height: img.height, target, quality, mock: test, prompt, created: rec.created };
      }),
    );
    const missing = saved.filter((s) => !s).length;
    if (missing && cost) await addLedger({ owner: writer.id, delta: (cost / count) * missing, reason: "refund", generation: gens[0].id, note: "Pictures the model did not return" });
    return { ok: true, images: saved.filter((s): s is CoverPicture => Boolean(s)), credits: await balance(writer.id), charged: cost - (cost / count) * missing, test };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await Promise.all(gens.map((g) => admin.collection("cover_generations").update(g.id, { status: "failed", error: message.slice(0, 1900) }).catch(() => undefined)));
    if (charge && cost) await addLedger({ owner: writer.id, delta: cost, reason: "refund", generation: gens[0].id, note: "Generation failed" }).catch(() => undefined);
    return {
      ok: false,
      status: 502,
      error: `${message.replace(/fetch failed/, "Could not reach the image service").replace(/\.?$/, ".")}${cost ? " Your credits were returned." : ""}`,
      credits: await balance(writer.id).catch(() => undefined),
    };
  }
}
