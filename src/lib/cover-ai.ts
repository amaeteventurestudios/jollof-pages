/**
 * AI cover art: what pictures cost and how the Desk writes the prompt.
 *
 * Pricing is pay-as-you-go with no subscription. Of every $10 a writer tops up, about $4 is
 * spent on the image model and the rest is margin (Stripe's fee comes out of the margin).
 * One credit is therefore worth 4 cents of model spend, and a picture costs what the model
 * charges for it, rounded up to whole credits.
 */

/** Dollars of model spend per credit: $4 of spend for every 100 credits sold at $10. */
export const CREDIT_SPEND_USD = 0.04;

export interface CreditPack {
  id: string;
  credits: number;
  cents: number;
  label: string;
}

/** $10 is the smallest top-up. Every pack is the same 10 credits per dollar. */
export const CREDIT_PACKS: CreditPack[] = [
  { id: "p10", credits: 100, cents: 1000, label: "$10" },
  { id: "p25", credits: 250, cents: 2500, label: "$25" },
  { id: "p50", credits: 500, cents: 5000, label: "$50" },
];

export type Quality = "draft" | "print";
export type Target = "front" | "back";

/**
 * Nano Banana 2 on fal.ai, per picture: $0.08 at 1K, $0.16 at 4K (fal.ai pricing, October 2026).
 * A draft is quick and cheap for trying ideas; print is 4K, which for a 2:3 cover is large
 * enough for a 6 x 9 in KDP front (1838 x 2775 px at 300 dpi).
 */
export const QUALITY: Record<Quality, { resolution: "1K" | "4K"; modelUsd: number; label: string; hint: string }> = {
  draft: { resolution: "1K", modelUsd: 0.08, label: "Draft", hint: "Fast, about 1000 px. For trying ideas." },
  print: { resolution: "4K", modelUsd: 0.16, label: "Print-ready 4K", hint: "Large enough for a paperback at 300 dpi." },
};

export function creditsFor(quality: Quality, count = 1): number {
  return Math.ceil(QUALITY[quality].modelUsd / CREDIT_SPEND_USD - 1e-9) * count;
}

/**
 * Image models a writer can run on their own OpenRouter key instead of buying credits. OpenRouter
 * bills the writer directly; Jollof Pages charges nothing. Any other OpenRouter image model can be
 * typed in by name.
 */
export const OPENROUTER_IMAGE_MODELS: { id: string; label: string; hint: string }[] = [
  { id: "google/gemini-2.5-flash-image", label: "Nano Banana (Google)", hint: "Quick and cheap, a few cents a picture." },
  { id: "google/gemini-3-pro-image-preview", label: "Nano Banana Pro (Google)", hint: "Sharper detail and lettering, up to 4K." },
  { id: "openai/gpt-5-image", label: "GPT Image (ChatGPT)", hint: "OpenAI's image model, as in ChatGPT." },
  { id: "openai/gpt-5-image-mini", label: "GPT Image mini (ChatGPT)", hint: "A cheaper OpenAI image model." },
];
export const DEFAULT_OPENROUTER_IMAGE_MODEL = OPENROUTER_IMAGE_MODELS[0].id;

/** OpenRouter model names look like "vendor/model" or "vendor/model:variant". */
export const isOpenRouterModel = (id: string) => /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/i.test(id) && id.length <= 120;

/** Pixel size from a PNG, JPEG or WebP header, or null. */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { width: u32(16), height: u32(20) };
  if (b.length > 30 && b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) {
    const kind = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (kind === "VP8X") return { width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (kind === "VP8 ") return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
    if (kind === "VP8L") {
      const n = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { width: 1 + (n & 0x3fff), height: 1 + ((n >> 14) & 0x3fff) };
    }
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      const len = (b[i + 2] << 8) | b[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
      i += 2 + len;
    }
  }
  return null;
}

/** How far a pack goes, for the top-up buttons. */
export function packReach(pack: CreditPack): { drafts: number; prints: number } {
  return { drafts: Math.floor(pack.credits / creditsFor("draft")), prints: Math.floor(pack.credits / creditsFor("print")) };
}

/** Aspect ratios the model accepts, portrait only (covers are tall). */
const ASPECTS: [string, number][] = [
  ["2:3", 2 / 3],
  ["3:4", 3 / 4],
  ["4:5", 4 / 5],
  ["9:16", 9 / 16],
  ["1:1", 1],
];

export function nearestAspect(width: number, height: number): string {
  const r = width / height;
  return ASPECTS.reduce((best, cur) => (Math.abs(cur[1] - r) < Math.abs(best[1] - r) ? cur : best))[0];
}

export interface CoverStyle {
  id: string;
  label: string;
  /** how the picture prompt asks for this look */
  text: string;
  /** what the Ideas button asks for in this look */
  ideas: string;
  /** the title lettering is the design itself, so the picture always carries the words */
  typeLed?: boolean;
}

export const STYLES = [
  {
    id: "photo",
    label: "Photograph",
    text: "a crisp, professional photograph with natural light and real textures",
    ideas:
      "Photographic covers that sell use one clear subject: a single meaningful object shot close on a plain or softly coloured background, a confident portrait cropped tight, or a simple real-life detail. Bright and clean, not dark and moody.",
  },
  {
    id: "illustrated",
    label: "Illustration",
    text: "a flat, modern editorial illustration with clean shapes and a soft, friendly palette",
    ideas:
      "Think of the flat illustrated covers on top self-help and lifestyle lists: a small, stylised figure or one symbolic object drawn in flat vector shapes, a soft pastel or bright background, and little decorative accents (sparkles, leaves, dots, squiggles) around it.",
  },
  {
    id: "type",
    label: "Bold type",
    text: "a bold, type-led cover: huge, heavy title lettering fills most of the cover on one solid, bright background colour, with at most one small graphic accent",
    ideas:
      "Type-led covers like the big self-help bestsellers: the title in huge, heavy lettering on a single solid, bright colour, maybe one or two words picked out in a contrasting colour or a different typeface, and almost nothing else.",
    typeLed: true,
  },
  {
    id: "lettered",
    label: "Hand lettering",
    text: "a hand-lettered cover: playful, hand-drawn title lettering mixing a script and a bold sans, surrounded by small doodles and decorative accents on a light, patterned or pastel background",
    ideas:
      "Hand-lettered covers like popular workbooks, journals and devotionals: the title drawn by hand, mixing a flowing script word with bold capitals, framed by small doodles (hearts, stars, leaves, sparkles, little shapes) on a light pastel or softly patterned background.",
    typeLed: true,
  },
  {
    id: "painterly",
    label: "Painting",
    text: "a rich painterly artwork with visible brush texture",
    ideas: "Painted covers that sell keep it simple: one object, flower, landscape or figure, painted loosely, with a calm background colour and room for big type.",
  },
  {
    id: "graphic",
    label: "Minimal graphic",
    text: "a bold minimal graphic design built from a few simple shapes and lots of negative space",
    ideas: "Minimal graphic covers: one strong symbol or a few geometric shapes that stand for the book's idea, two or three flat colours, lots of empty space and big clean type.",
  },
  {
    id: "vintage",
    label: "Vintage print",
    text: "a vintage screen-printed poster look with grain and limited ink colours",
    ideas: "Vintage print covers: a retro poster or screen-print look, two or three ink colours, paper grain, and a simple central image with chunky retro type.",
  },
  {
    id: "abstract",
    label: "Abstract",
    text: "an abstract composition of colour, light and form",
    ideas: "Abstract covers: colour fields, gradients, brush marks or organic shapes that carry the book's feeling, with the title set large and clean on top.",
  },
] as const satisfies readonly CoverStyle[];
export type StyleId = (typeof STYLES)[number]["id"];

const styleOf = (id: string): CoverStyle => STYLES.find((s) => s.id === id) ?? STYLES[0];
/** The look asked for on a side: a back cover never takes a type-led style's lettering, only its colours and accents. */
const lookFor = (s: CoverStyle, target: string) =>
  target === "back" && s.typeLed ? `a plain background in the front cover's colours with, at most, one or two of its small graphic accents (${s.label.toLowerCase()} style, but no lettering)` : s.text;
/** The title lettering is the design, so the picture must carry the words. */
export const isTypeLed = (id: string) => Boolean(styleOf(id).typeLed);

/**
 * What the Ideas button asks the writer's model for: ideas in the chosen style that look like the
 * covers actually selling in this book's genre, not generic "cinematic" scenes.
 */
export function coverIdeasAsk(styleId: string, target: string, count: number): string {
  const s = styleOf(styleId);
  if (target === "back") {
    return [
      `Suggest ${count} different ideas for the BACK cover background: ${lookFor(s, "back")}.`,
      "It sits behind a paragraph of text and a barcode, so it must be quiet and low in detail, carrying on the front cover's colours and motifs (a soft continuation of the pattern, one small motif, a gentle colour field).",
      "One or two sentences each. No words in the picture.",
    ].join(" ");
  }
  return [
    `Suggest ${count} different front cover ideas in this style: ${s.label}, ${s.text}.`,
    s.ideas,
    "First think about what the current bestsellers in THIS book's Amazon category really look like (for example: self-help and personal growth for women often use huge confident type on one bright solid colour, flat pastel illustrations with a small figure and doodles, or one simple symbolic object; business books use bold type and one icon; thrillers use dark photos with huge type; romance uses illustrated couples or objects). Each idea should look at home next to those top sellers at thumbnail size, and stand out by colour or one clear idea.",
    s.typeLed
      ? "The title lettering IS the design: for each idea say how the title is set (weight, case, which words are biggest, colours), the background colour, and any small graphic accents."
      : "Say what the picture shows, the colours, and where the title sits and how big, because the title is added on top later and must read at thumbnail size.",
    "Make the ideas clearly different from each other. Two or three plain sentences each, the way a cover designer would brief an illustrator. Avoid stock clichés: no moody 'cinematic' lighting, no people at meeting tables, by windows or in silhouette against a sunset, unless the book truly calls for it. Don't copy any real book's cover or name other books.",
  ].join(" ");
}

export interface PromptInput {
  target: Target;
  style: StyleId;
  /** what the writer wants to see, in their words */
  idea: string;
  book: { title: string; subtitle?: string; author: string; description?: string };
  /** the colours picked in the cover designer */
  palette: { bg: string; fg: string; accent: string };
  usePalette: boolean;
  /** put the title and author on the picture instead of adding them in the designer */
  lettering: boolean;
  aspect: string;
  /** how much of each edge the printer may trim, plus a safe margin */
  edgePercent: number;
  /** a reference picture is sent along, such as the current front cover */
  matchReference: boolean;
}

function firstSentences(text: string, max = 320): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const stop = cut.lastIndexOf(". ");
  return (stop > 80 ? cut.slice(0, stop + 1) : cut.replace(/\s+\S*$/, "") + "…").trim();
}

/** Words only a prompt with lettering contains, so a result can tell whether it carries the title. */
export const LETTERING_MARK = "on the cover, large, clear and spelled exactly as given";

/** The starting prompt the Desk writes for the writer, who can then edit it. */
export function buildCoverPrompt(p: PromptInput): string {
  const style = lookFor(styleOf(p.style), p.target);
  const typeLed = p.target === "front" && isTypeLed(p.style);
  const parts: string[] = [];
  const about = p.book.description ? ` The book is about: ${firstSentences(p.book.description)}` : "";
  const idea = p.idea.trim() ? ` Show ${p.idea.trim().replace(/\.$/, "")}.` : "";

  if (p.target === "front") {
    parts.push(`Book cover artwork for "${p.book.title}"${p.book.subtitle ? `, ${p.book.subtitle}` : ""}.${about}${idea}`);
    parts.push(`Make it ${style}.`);
  } else {
    parts.push(`Back cover artwork for the book "${p.book.title}", in the same style and colours as its front cover.${idea}`);
    parts.push(`Make it ${style}, but quiet and low in detail, because a paragraph of text sits on top. Keep the bottom-right corner plain: a barcode goes there.`);
  }
  if (p.matchReference) parts.push("Match the look, colours and mood of the attached reference picture.");
  if (p.usePalette) {
    parts.push(
      `Use this colour palette and keep to it: main colour ${p.palette.bg}, accent ${p.palette.accent}, and ${p.palette.fg} for anything light or for highlights.`,
    );
  }
  if (p.target === "front" && (p.lettering || typeLed)) {
    parts.push(`Set the title "${p.book.title}"${p.book.subtitle ? ` and subtitle "${p.book.subtitle}"` : ""} and the author name "${p.book.author}" ${LETTERING_MARK}.`);
  } else if (p.target === "front") {
    parts.push("Do not include any text, letters or numbers: the title is added later. Leave calm, uncluttered space in the top third for the title and at the bottom for the author name.");
  } else {
    parts.push("No text, letters or numbers.");
  }
  parts.push(
    `Flat, full-bleed artwork only: no border, no frame, no mockup, no 3D book, no shadow around it. Portrait, ${p.aspect}. Keep faces and important detail at least ${p.edgePercent}% in from every edge, because the printer trims there.`,
  );
  return parts.join(" ");
}

/** A short, safe file name for a generated picture. */
export function generationFileName(title: string, target: Target, ext: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50);
  return `${base || "cover"}-${target}-${Date.now().toString(36)}.${ext}`;
}
