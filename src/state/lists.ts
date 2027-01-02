// A list in the settings is saved whole, while another device may change it too. What was done to it here is made again on the list
// as it is by then. No UI, no I/O.

/** What is done to a list, whatever it holds by then. */
export type ListChange = (now: string[]) => string[];

/** Those of `to` that were not moved: the most that stand in the order they had in `from`. Where two changed places the later one
 *  counts as the one that stayed, so that the other was put before it. */
function unmoved(from: readonly string[], to: readonly string[]): Set<string> {
  const kept = to.filter((x) => from.includes(x)), at = kept.map((x) => from.indexOf(x)), run = kept.map(() => 1);
  for (let i = kept.length - 1; i >= 0; i--) for (let j = i + 1; j < kept.length; j++) if (at[j]! > at[i]!) run[i] = Math.max(run[i]!, run[j]! + 1);
  const out = new Set<string>();
  let least = -1;
  for (let left = Math.max(0, ...run); left > 0; left--) {
    const i = run.findLastIndex((n, k) => n === left && at[k]! > least);
    least = at[i]!;
    out.add(kept[i]!);
  }
  return out;
}

/** The change that made `to` of `from`: what was taken off goes, and what was added or moved goes before the one it stands before
 *  (last, when it stands last). What another device added stays, and what it took off is not brought back. Nothing stands there twice,
 *  also when it was saved twice. */
export const listChange = (from: readonly string[], to: readonly string[]): ListChange => {
  const stay = unmoved(from, to);
  return (now) => {
    const out = now.filter((x) => !from.includes(x) || stay.has(x));
    for (const [i, x] of [...to.entries()].reverse()) {
      if (out.includes(x) || (from.includes(x) && !now.includes(x))) continue;
      const next = to.slice(i + 1).find((y) => out.includes(y));
      out.splice(next === undefined ? out.length : out.indexOf(next), 0, x);
    }
    return [...new Set(out)];
  };
};
