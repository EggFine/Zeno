/** A pairing link ("https://zeno.you.workers.dev/#pair=AB12CD34") in its parts; null for any other text. */
export function pairOf(text: string): { url: string; code: string } | null {
  const m = text.trim().match(/^(https?:\/\/[^\s#]+?)\/?#pair=([A-Za-z0-9-]{8,12})$/);
  return m ? { url: m[1]!, code: m[2]!.replace(/-/g, "").toUpperCase() } : null;
}
