// The line under what Zeno posts for its owner: GitHub comments, pull requests and mail, and its replies in Slack and Discord.
// Both sides write it from here, so what Settings previews is what goes out. No UI, no I/O; `zh` is the team's language.

/** Who signs, as the place it is posted to writes them: `zeno` a link where links work, `owner` a mention, "" when not known.
 *  `mark` is `zeno` with its icon, where text holds pictures: for Zeno's own line alone, an owner's text goes out as it was written. */
export type SignedBy = { zeno: string; mark?: string; owner: string; agent?: string; model?: string };

/** `website/public/signature.png`, a black ring, and `signature-dark.png`, a white one. Comments already posted load them from there:
 *  never move or remove those files. */
const PICTURE = "https://zeno.eggfine.com/signature";
/** Zeno's icon for a `mark` on GitHub, in the page's appearance. The black ring is on a white tile, for a mail reader that is dark and
 *  knows no `<picture>`; the space before the name is in the picture, as it would be underlined as text. Keep the space in `media`:
 *  without it GitHub shows the system's appearance to a reader who chose the other one there. No double quotes: a shell takes them
 *  out of what an agent posts with `--body "…"`. The addresses have to have quotes, though, or the app's Markdown shows the tag as text. */
export const SIGNATURE_ICON = `<picture><source media='(prefers-color-scheme: dark)' srcset='${PICTURE}-dark.png'><img src='${PICTURE}.png' width=20 height=16 align=absmiddle alt></picture>`;
/** A text from GitHub for a place that shows no pictures, such as a commit message. */
export const withoutIcon = (text: string): string => text.replace(/<picture><source\b[^<>]*><img\b(?=[^<>]*\bzeno\.eggfine\.com\/signature\.png)[^<>]*><\/picture>/g, "");
/** At most `max` characters of a text from GitHub, without a part of the icon's tag at the end, which would show as text. */
export function cutText(text: string, max: number): string {
  const cut = text.slice(0, max);
  if (cut.length < text.length) for (let n = SIGNATURE_ICON.length - 1; n > 0; n--) if (cut.endsWith(`[${SIGNATURE_ICON.slice(0, n)}`)) return cut.slice(0, -n - 1);
  return cut;
}
/** The address to load an image of a document from in the app, whose Markdown leaves a `<source>` out: the icon has one for dark. */
export const pictureFor = (src: string, dark: boolean): string => (dark && src === `${PICTURE}.png` ? `${PICTURE}-dark.png` : src);

/** What a text of the owner's own may hold, filled in for each message. */
export const SIGNATURE_PARTS = ["{zeno}", "{owner}", "{agent}", "{model}"] as const;
export const SIGNATURE_MAX = 200;

const TEMPLATE = {
  en: "Done by {zeno}, {owner}'s AI team ({model})",
  zh: "由 {owner} 的 AI 团队 {zeno} 完成（{model}）",
};
/** Zeno's own line with its blanks, which an owner's change starts from. */
export const signatureTemplate = (zh: boolean) => (zh ? TEMPLATE.zh : TEMPLATE.en);

/** One line, however it was typed. Zeno's own, unchanged, is kept as "": it goes on following the team's language. */
export function cleanSignature(v: unknown): string {
  const text = String(v ?? "").replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim().slice(0, SIGNATURE_MAX).trim();
  return text === TEMPLATE.en || text === TEMPLATE.zh ? "" : text;
}

/** Zeno's own line, plain words for readers who never heard of Zeno: an AI did this, whose it is, and which model. The last two are
 *  left out when they are not known. The member is not named: to a stranger "Lead" reads as a person's job. */
function ownLine(by: SignedBy, zh: boolean): string {
  const zeno = by.mark ?? by.zeno;
  if (zh) {
    // a Latin name stands apart from the Chinese around it
    const owner = /^[\x21-\x7e]/.test(by.owner) ? ` ${by.owner} ` : by.owner;
    return `由${owner ? `${owner}的` : ""} AI 团队 ${zeno} 完成${by.model ? `（${by.model}）` : ""}`;
  }
  const team = by.owner ? `${by.owner}${/s$/i.test(by.owner) ? "'" : "'s"} AI team` : "an AI team";
  return `Done by ${zeno}, ${team}${by.model ? ` (${by.model})` : ""}`;
}

/** The line for one message: the owner's `text` with its blanks filled, or Zeno's own where there is none. */
export function signatureLine(text: string | undefined, by: SignedBy, zh: boolean): string {
  const own = cleanSignature(text);
  if (!own) return ownLine(by, zh);
  const fill: Record<string, string> = { zeno: by.zeno, owner: by.owner || (zh ? "主人" : "its owner"), agent: by.agent || "Zeno", model: by.model || "AI" };
  return own.replace(/\{(zeno|owner|agent|model)\}/g, (_, part: string) => fill[part]!);
}
