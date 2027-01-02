// What is being written in a conversation beside the team's own: on a task's page (by the task's id) and on a pull request's
// (by "owner/repo#1"). Kept while the app runs, so that leaving the page loses neither the words nor what could not be sent.
import { signal, untracked } from "nsh";

/** A message that could not be sent, as far as the app knows: it may have got through and only the reply was lost. */
type Failed<F> = { id: string; text: string; act: boolean; files: readonly F[]; /** The way it went, as the page calls it. */ way?: string };
type Draft<F> = {
  text: string;
  /** An agreed step to carry out, not something to talk about. */ act: boolean;
  failed?: Failed<F>;
  /** What was being written when the step took the box: no part of it, and back once the step is sent or dropped. */ aside?: Box<F>;
};
type Box<F> = { draft?: Draft<F>; files: readonly F[] };

/** `m` back in the box, above what was typed since. A step and other words never join: the words would go out as an order. */
function withBack<F>({ draft: now, files }: Box<F>, m: Failed<F>): Box<F> {
  const words = !!now?.text.trim();
  if (now?.act && !m.act) return { draft: { ...now, aside: withBack(now.aside ?? { files: [] }, m) }, files };
  if (m.act && !now?.act && (words || files.length)) return { draft: { text: m.text, act: true, failed: m, aside: { draft: now, files } }, files: m.files };
  return { draft: { ...now, text: words ? `${m.text}\n${now!.text}` : m.text, act: m.act, failed: m }, files: [...m.files, ...files] };
}

/** `files` makes the set of files attached to one box. */
export function createDrafts<A extends { list: { (): F[]; update: (f: (now: F[]) => F[]) => void } }, F = ReturnType<A["list"]>[number]>(files: () => A) {
  const all = signal<ReadonlyMap<string, Draft<F>>>(new Map());
  const attached = new Map<string, A>();
  const filesOf = (key: string) => { const it = attached.get(key) ?? files(); attached.set(key, it); return it; };
  const box = (key: string): Box<F> => untracked(() => ({ draft: all().get(key), files: attached.get(key)?.list() ?? [] }));
  const put = (key: string, next: Box<F>) => {
    all.update((now) => { const map = new Map(now); if (next.draft) map.set(key, next.draft); else map.delete(key); return map; });
    if (next.files !== box(key).files && (next.files.length || attached.has(key))) filesOf(key).list.update(() => [...next.files]);
  };
  return {
    of: (key: string): Draft<F> | undefined => all().get(key),
    files: filesOf,
    /** An emptied box forgets what failed, and holds again what a step had put aside. */
    set(key: string, text: string) {
      const { draft: was, files } = box(key);
      if (text) put(key, { draft: { ...was, text, act: !!text.trim() && !!was?.act }, files });
      else put(key, was?.aside ? { draft: was.aside.draft, files: [...files, ...was.aside.files] } : { files });
    },
    /** An agreed step goes into the box, to be sent or changed first; what is in it is kept aside. */
    step(key: string, text: string) {
      const now = box(key);
      if (now.draft?.act && now.draft.text === text) return;
      put(key, { draft: { text, act: true, aside: now.draft?.text.trim() || now.files.length ? now : now.draft?.aside }, files: [] });
    },
    /** The message in the box as it leaves. The same words sent again after a failure keep their id, so that the server takes them once. */
    leaving(key: string, text: string, act: boolean, sent: readonly F[] = []): { id: string; way?: string } {
      const f = untracked(all).get(key)?.failed;
      return f && f.text === text && f.act === act && f.files.length === sent.length && f.files.every((x, i) => x === sent[i]) ? { id: f.id, way: f.way } : { id: `local:${crypto.randomUUID()}` };
    },
    /** It could not be sent: back in the box. */
    giveBack(key: string, m: Failed<F>) { put(key, withBack(box(key), m)); },
  };
}
