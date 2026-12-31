/** A Markdown document (an agent's report) rather than an image: shown as a file card, opened in a reader. */
export const isDoc = (url: string) => /\.(md|markdown)(\?|$)/i.test(url);
/** A file the client can decode as an image: the types the server serves inline as images (backend/cloud/src/uploads.ts).
 *  Anything else — a log, a patch, a pptx, an svg the server sends as a download — is a file card; sending it to the image
 *  decoder only ever fails, and a failed load reads as "the image expired" while the file is perfectly fine.
 *  Extensionless uploads and local previews keep their image behavior; the preview of any other file ends in "#name". */
export const isImage = (url: string) => {
  if (/^(blob:|data:image\/)/i.test(url)) return !url.includes("#");
  const name = url.replace(/[?#].*$/, "").split("/").pop() || "";
  return !name.includes(".") || /\.(png|jpe?g|gif|webp|avif|heic|heif|bmp)$/i.test(name);
};
/** An attachment's file name for display, without the storage ids ("1731-1732-report.md", "1731…-ab12cd34-a.pdf"). */
export const attachmentName = (url: string) => {
  if (/^blob:/i.test(url) && url.includes("#")) return decodeURIComponent(url.slice(url.indexOf("#") + 1));
  const last = decodeURIComponent(url.replace(/[?#].*$/, "").split("/").pop() || "");
  return last.replace(/^(\d{10,}-)+([0-9a-f]{8}-(?=.))?/, "") || last;
};
/** The default reach of `recentDocs`, in days. */
export const RECENT_DOC_DAYS = 7;
/**
 * The Markdown reports attached to `events` in the last `days` days (every one with `Infinity`), newest first, each
 * file once. A file uploaded again (a report rewritten after its first post) gets a new storage timestamp, so files
 * are told apart by their display name within one conversation (a task, a channel or the main chat) and only the
 * newest upload is listed; two tasks' `report.md` both list.
 */
export function recentDocs(events: { ts: string; attachments?: string[]; ref?: string; channel?: string }[], now = Date.now(), days = RECENT_DOC_DAYS): { path: string; name: string; ts: string }[] {
  const since = Number.isFinite(days) ? new Date(now - days * 86_400_000).toISOString() : "";
  const seen = new Set<string>();
  const out: { path: string; name: string; ts: string }[] = [];
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.ts < since) break;
    for (const path of [...(e.attachments ?? [])].reverse()) {
      const name = attachmentName(path);
      const key = `${e.ref ?? ""}|${e.channel ?? ""}|${name}`;
      if (!isDoc(path) || seen.has(key)) continue;
      seen.add(key);
      out.push({ path, name, ts: e.ts });
    }
  }
  return out;
}

/**
 * A report's title for lists: its first level-1 heading as plain text ("# **Q4** [plan](x)" → "Q4 plan"), or null
 * when it has none and the file name has to do.
 */
export function docTitle(text: string): string | null {
  let fence = false;
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) continue;
    const m = /^ {0,3}#\s+(.+?)(?:\s+#+)?\s*$/.exec(line);
    if (!m) continue;
    const plain = m[1]
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/(\*\*|__|\*|_|~~|`)(\S(?:.*?\S)?)\1/g, "$2")
      .trim();
    if (plain) return plain;
  }
  return null;
}

/** A long file name cut in its middle ("Quarterly-re…final.xlsx"): the end tells the kind and the version. */
export const shortName = (name: string, max = 20): string => {
  const c = [...name], w = (x: string) => (/[\u1100-\uffdc]/.test(x) ? 2 : 1); // a CJK character is as wide as two letters
  if (c.reduce((n, x) => n + w(x), 0) <= max) return name;
  const take = (from: string[], room: number) => { const out: string[] = []; for (const x of from) { room -= w(x); if (room < 0) break; out.push(x); } return out; };
  const tail = take([...c].reverse(), Math.floor(max / 2) - 1).reverse();
  return `${take(c, max - 1 - tail.reduce((n, x) => n + w(x), 0)).join("")}…${tail.join("")}`;
};
