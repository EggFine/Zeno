// What is being written in a conversation beside the team's own: on a task's page (by the task's id) and on a pull request's
// (by "owner/repo#1"). Kept while the app runs, so that leaving the page loses neither the words nor what could not be sent.
import { signal, untracked } from "nsh";

/** A message that could not be sent, as far as the app knows: it may have got through and only the reply was lost. */
type Failed<F> = { id: string; text: string; act: boolean; files: readonly F[]; /** The way it went, as the page calls it. */ way?: string };
type Draft<F> = { text: string; /** An agreed step to carry out, not something to talk about. */ act: boolean; failed?: Failed<F> };

/** `files` makes the set of files attached to one box. */
export function createDrafts<A extends { list: { (): F[]; update: (f: (now: F[]) => F[]) => void } }, F = ReturnType<A["list"]>[number]>(files: () => A) {
  const all = signal<ReadonlyMap<string, Draft<F>>>(new Map());
  const attached = new Map<string, A>();
  const put = (key: string, draft: Draft<F> | null) => all.update((now) => { const next = new Map(now); if (draft) next.set(key, draft); else next.delete(key); return next; });
  const filesOf = (key: string) => { const it = attached.get(key) ?? files(); attached.set(key, it); return it; };
  return {
    of: (key: string): Draft<F> | undefined => all().get(key),
    files: filesOf,
    /** `act` left out, it stays what it was: an agreed step until the box is empty. An emptied box forgets what failed. */
    set(key: string, text: string, act?: boolean) {
      const was = untracked(all).get(key);
      put(key, text ? { ...was, text, act: !!text.trim() && (act ?? was?.act ?? false) } : null);
    },
    /** The message in the box as it leaves. The same words sent again after a failure keep their id, so that the server takes them once. */
    leaving(key: string, text: string, act: boolean, sent: readonly F[] = []): { id: string; way?: string } {
      const f = untracked(all).get(key)?.failed;
      return f && f.text === text && f.act === act && f.files.length === sent.length && f.files.every((x, i) => x === sent[i]) ? { id: f.id, way: f.way } : { id: `local:${crypto.randomUUID()}` };
    },
    /** It could not be sent: back in the box, above what was typed since. */
    giveBack(key: string, m: Failed<F>) {
      const now = untracked(all).get(key);
      put(key, { text: now?.text.trim() ? `${m.text}\n${now.text}` : m.text, act: m.act || !!now?.act, failed: m });
      if (m.files.length) filesOf(key).list.update((list) => [...m.files, ...list]);
    },
  };
}
