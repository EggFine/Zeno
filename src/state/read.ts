// One record per event, shared by the main chat and all channel views on this device.
type ReadEvent = { id: string; ts: string; kind: string; text: string; thread?: boolean; from?: string; ref?: string; channel?: string };
/** `late`: came in with an earlier time than what was there, so it stands above it. Neither `through` nor what is read below it says
 *  anything of it: it is unread until it was on screen itself. `seq`: how far the server's messages went when `through` was set. */
export type MessageReadState = { through: string; ids: string[]; marked?: string[]; late?: string[]; seq?: number };
export const isRead = (e: ReadEvent, state: MessageReadState) => e.kind === "owner" || (e.kind === "system" && /^hub/.test(e.from ?? "")) || (!(state.marked ?? []).includes(e.id) && (state.ids.includes(e.id) || (e.ts <= state.through && !(state.late ?? []).includes(e.id))));
export function unreadEvents<T extends ReadEvent>(events: T[], state: MessageReadState): T[] {
  const ids = new Set(state.ids), late = new Set(state.late);
  return events.filter((e) => !e.thread && e.kind !== "owner" && ((state.marked ?? []).includes(e.id) || ((e.ts > state.through || late.has(e.id)) && !ids.has(e.id))) && !(e.kind === "system" && (/^hub/.test(e.from ?? "") || e.text.startsWith("⚙️ 设置已更新"))));
}
/** `seen`: each of them was on screen itself, or opened; else they were read as what stands above the newest one on screen. */
export function markRead(state: MessageReadState, events: ReadEvent[], seen = false): MessageReadState {
  const ids = new Set(state.ids), late = new Set(state.late);
  const add = events.filter((e) => e.kind !== "owner" && (late.has(e.id) ? seen : e.ts > state.through) && !ids.has(e.id) && !(state.marked ?? []).includes(e.id));
  for (const e of add) late.delete(e.id);
  return add.length ? { ...state, ids: [...new Set([...state.ids, ...add.map((e) => e.id)])], ...(state.late ? { late: [...late] } : {}) } : state;
}
/** Whether the owner has read it on another device, as far as what came in after it tells: they wrote in that conversation, or
 *  about the same thing. */
export const readElsewhere = (e: ReadEvent, later: ReadEvent[]): boolean =>
  later.some((o) => o.kind === "owner" && (o.ref ? o.ref === e.ref : !o.thread && !e.thread && (o.channel ?? "") === (e.channel ?? "")));

export function toggleMessageRead(state: MessageReadState, e: ReadEvent): MessageReadState {
  if (isRead(e, state)) return { ...state, marked: [...new Set([...(state.marked ?? []), e.id])] };
  return { ...state, marked: (state.marked ?? []).filter((id) => id !== e.id), ids: [...new Set([...state.ids, e.id])] };
}
