/** Read only completed assistant messages, never result-like text in tool output. */
export function codexMessage(event: any): string | undefined {
  if (event.type === "item.completed" && event.item?.type === "agent_message" && typeof event.item.text === "string") return event.item.text;
}

/** Codex's plan (its `update_plan` tool) in the form of a TodoWrite list. It comes whole each time and says only which
 *  items are done, so the first one that is not counts as the one in progress. */
export function codexTodos(event: any): { todos: { content: unknown; status: string }[] } | undefined {
  if (event?.item?.type !== "todo_list" || !Array.isArray(event.item.items)) return;
  const items: any[] = event.item.items, at = items.findIndex((t) => !t?.completed);
  return { todos: items.map((t, i) => ({ content: t?.text, status: t?.completed ? "completed" : i === at ? "in_progress" : "pending" })) };
}

/** Whether the agent began a step: anything but words, thoughts, notices and its plan. A command counts when it starts, as
 *  the end of one left running may come after the report; some other steps are only named once they are done. */
export function codexStep(event: any): boolean {
  const type = event?.item?.type;
  return typeof type === "string" && !/^(agent_message|reasoning|todo_list|error)$/.test(type) && (event.type === "item.started" || type !== "command_execution");
}

/** A turn that died before any assistant message. Codex prints this on stdout
 *  (`error`, then the same text again as `turn.failed`); stderr may only have
 *  an unrelated models-refresh timeout. Dropping it left classify with nothing
 *  to call a quota wall, so the run was "no result" and the medic was woken. */
export function codexTurnError(event: any): string | undefined {
  let message: unknown;
  if (event?.type === "error") message = event.message;
  else if (event?.type === "turn.failed") message = typeof event.error === "string" ? event.error : event.error?.message;
  else return;
  return typeof message === "string" && message.trim() ? message.trim() : undefined;
}

export function codexMessages(raw: string): string {
  let seenError = "";
  return raw.split("\n").flatMap((line) => {
    try {
      const event = JSON.parse(line);
      const text = codexMessage(event);
      if (text) return [text];
      const failure = codexTurnError(event);
      if (!failure || failure === seenError) return [];
      seenError = failure;
      return [`ERROR: ${failure}`];
    } catch { return []; }
  }).join("\n\n");
}
