// The owner's files sent with a chat message (POST /api/uploads, then POST /api/messages {attachments}).
// Shared by the Worker and the local hub server (backend/src/server.ts) so both accept the same files.

export const MAX_UPLOAD = 25 * 1024 * 1024;
/** The fleet's own files, for a message to the owner. */
export const MAX_MEDIA = 30_000_000;
export const MAX_ATTACHMENTS = 10;
/** The app sends a larger file in parts of this size (POST /api/uploads/part), each a request of its own. A phone waits a
 *  minute for a request's answer, which a poor uplink does not reach with a whole picture (an Android emulator held to
 *  40 kbit/s not even with 128 KB); a part gets through, and only the part that was cut off is sent again. */
export const UPLOAD_PART = 32 * 1024;

/** The parts of a file in one request (?n=&of=, then &name=&type= with the first, &id= with the others): which one they
 *  start with and the id they are stored under, or why they are refused. On a good connection a request carries several.
 *  Every part but the last is full, so `n` says where the bytes belong, whenever they come, and `of` keeps the whole under
 *  MAX_UPLOAD. */
export function uploadPart(q: URLSearchParams, size: number): { id: string; n: number } | { error: string; status: number } {
  const whole = (k: string) => (/^\d{1,4}$/.test(q.get(k) ?? "") ? Number(q.get(k)) : NaN);
  const n = whole("n"), of = whole("of"), id = n === 0 ? uploadId(q.get("name") ?? "") : q.get("id") ?? "";
  if (!(of >= 1) || !(n < of) || !/^\d{13}-[0-9a-f]{8}-/.test(id) || !isMediaPath(`/media/${id}`)) return { error: "bad part", status: 400 };
  if (of * UPLOAD_PART >= MAX_UPLOAD + UPLOAD_PART) return uploadProblem(MAX_UPLOAD + 1)!;
  const end = n + Math.ceil(size / UPLOAD_PART);
  if (!size || end > of || (end < of && size % UPLOAD_PART)) return { error: "bad part size", status: 400 };
  return { id, n };
}

/** The image's real type from its first bytes. Phone clients often send no type, "image/jpg" or
 * "application/octet-stream" for photos; trusting the bytes is both more lenient and safer. */
export function sniffImage(head: Uint8Array, declared = ""): string {
  const b = (i: number) => head[i] ?? -1;
  const ascii = (i: number, n: number) => String.fromCharCode(...head.slice(i, i + n));
  if (b(0) === 0x89 && ascii(1, 3) === "PNG") return "image/png";
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "image/jpeg";
  if (ascii(0, 4) === "GIF8") return "image/gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return "image/webp";
  if (ascii(0, 2) === "BM") return "image/bmp";
  if (ascii(4, 4) === "ftyp") {
    const brand = ascii(8, 4);
    if (/^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(brand)) return brand.startsWith("mif") || brand.startsWith("msf") ? "image/heif" : "image/heic";
    if (/^avi[fs]$/.test(brand)) return "image/avif";
  }
  if (declared === "image/jpg") return "image/jpeg";
  // it becomes a header when the file is read back: a type and nothing else
  return /^[\w.+-]{1,60}\/[\w.+-]{1,100}(;\s*charset=[\w-]{1,30})?$/i.test(declared) ? declared : "application/octet-stream";
}

/** Why the owner's upload is refused (null: it is taken). Any type is: what a browser could run is only ever served as a
 *  download (mediaHeaders). */
export function uploadProblem(size: number): { error: string; status: number } | null {
  if (size > MAX_UPLOAD) return { error: "file too large (25 MB max)", status: 413 };
  if (!size) return { error: "empty file", status: 400 };
  return null;
}

/** A file's name as part of a path and a URL: letters of any language stay ("报价单.pdf"), all else becomes "_". Its end is
 *  kept, with the extension; 60 characters are at most 180 bytes, under the 255 a file system takes with the id before it. */
export const safeName = (name: string) => [...name.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}_.\-]/gu, "_").replace(/\.{2,}/g, ".")].slice(-60).join("");
/** One of the hub's own files: "/media/<id>". */
export const isMediaPath = (v: unknown): v is string => typeof v === "string" && /^\/media\/[\p{L}\p{N}_][\p{L}\p{M}\p{N}_.\-]*$/u.test(v) && !v.includes("..");

/** A stored upload's id: unique, and safe as a file name and a URL segment. */
export const uploadId = (name: string) => `${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeName(name) || "file"}`;

/** A message's attachments: up to 10 paths of the hub's own media ("/media/<id>"); null when malformed. */
export function ownerAttachments(v: unknown): string[] | null {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > MAX_ATTACHMENTS) return null;
  return v.every(isMediaPath) ? (v as string[]) : null;
}

/** Media is served from the app's own origin: anything a browser could run as a page (HTML, SVG, XML, JS…) is sent as a
 *  download, never rendered, and every response is sandboxed — an uploaded file must not be able to read the session. */
export function mediaHeaders(type: string, name: string): Record<string, string> {
  const t = String(type || "application/octet-stream").toLowerCase();
  const inline = /^(image\/(png|jpe?g|gif|webp|avif|heic|heif|bmp)|video\/[\w.+-]+|audio\/[\w.+-]+|application\/pdf|text\/plain)(;|$)/.test(t);
  const own = name.replace(/^\d{13}-(?:[0-9a-f]{8}-)?/, "") || name, ascii = own.replace(/[^\w.\-]/g, "_");
  return {
    "content-type": inline ? t : "application/octet-stream",
    // the name it was sent with, not the id before it
    "content-disposition": `${inline ? "inline" : "attachment"}; filename="${ascii}"${ascii === own || !/[^\x20-\x7e]/.test(own) ? "" : `; filename*=UTF-8''${encodeURIComponent(own)}`}`,
    "x-content-type-options": "nosniff",
    "content-security-policy": "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'",
    "cache-control": "private, max-age=31536000",
  };
}

/** Native players probe the file and seek with single byte-range requests. */
export function mediaResponse(req: Request, blob: Blob, type: string, name: string): Response {
  const headers = mediaHeaders(type, name);
  headers["accept-ranges"] = "bytes";
  headers["content-length"] = String(blob.size);
  if (req.method === "HEAD") return new Response(null, { headers });
  const range = req.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/i);
  if (!range || (!range[1] && !range[2]) || req.headers.has("if-range")) return new Response(blob, { headers });

  const start = range[1] ? Number(range[1]) : Math.max(0, blob.size - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), blob.size - 1) : blob.size - 1;
  if (start > end) {
    headers["content-range"] = `bytes */${blob.size}`;
    headers["content-length"] = "0";
    return new Response(null, { status: 416, headers });
  }
  headers["content-range"] = `bytes ${start}-${end}/${blob.size}`;
  headers["content-length"] = String(end - start + 1);
  return new Response(blob.slice(start, end + 1), { status: 206, headers });
}
