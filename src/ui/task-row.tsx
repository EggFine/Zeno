/** A task in a list, the same two looks on every page: one at work is a card with its steps, any other is a line. */
import { Text, View, windowSize } from "nsh";
import { L } from "../state/i18n";
import { Indicator, type IndicatorStatus, statusColor, TaskMark } from "./controls";
import { StepPart } from "./motion";
import { colors } from "./theme";
import { textSize } from "./tokens";

/** A task's state: its label, its color (its mark's) and a sign for plain text. */
export const taskStates = (): Record<string, [label: string, color: string, sign: string]> => {
  const waits = statusColor("waiting");
  return {
    discussion: [L("Discussion", "讨论"), colors.muted, "…"],
    active: [L("In progress", "进行中"), statusColor("running"), "●"], inbox: [L("Queued", "排队中"), colors.muted, "○"], waiting: [L("Waiting on subtasks", "等子任务"), waits, "○"], nohost: [L("Waiting for a computer", "等电脑"), waits, "○"], parked: [L("Waiting on external result", "等外部结果"), waits, "○"],
    paused: [L("Paused", "已暂停"), colors.muted, "○"], blocked: [L("Needs your decision", "等你决定"), waits, "!"], failed: [L("Failed", "失败"), statusColor("error"), "✕"], done: [L("Done", "完成"), colors.muted, "✓"], cancelled: [L("Cancelled", "已取消"), colors.muted, "✕"],
  };
};

/** A task's state as a status dot: running blue, waiting yellow, done green, failed red, the rest grey. */
export const taskDot: Record<string, IndicatorStatus> = { active: "running", blocked: "waiting", failed: "error", done: "done", cancelled: "idle", inbox: "queued", waiting: "waiting", nohost: "waiting", parked: "waiting", paused: "idle", discussion: "idle" };

/** How far a run is in its own plan: a part per step, filled up to the one in progress. */
export function StepBar(props: { plan: { state: "done" | "active" | "todo" }[]; testID?: string }) {
  const at = () => props.plan.filter((p) => p.state !== "todo").length;
  return (
    <View testID={props.testID} accessibilityLabel={L(`Step ${at()} of ${props.plan.length}`, `第 ${at()} 步，共 ${props.plan.length} 步`)} style={{ flexDirection: "row", gap: props.plan.length > 12 ? 2 : 4 }}>
      <Each of={props.plan} key="index">{(p) => <StepPart on={p().state !== "todo"} height={5} />}</Each>
    </View>
  );
}

/** What a list row says of a task that is not at work. */
export type TaskLineProps = {
  state?: string;
  title: string;
  /** What to say about it: what came of it, or what it waits for. Its state says itself, unless it is done. */
  note?: string;
  time?: string;
  /** The state is said elsewhere (the heading over the list). */
  quiet?: boolean;
  /** What there is to say goes under the title on a wide screen too. */
  stacked?: boolean;
  noteTestID?: string;
};

/**
 * One line: its mark, its title, what there is to say, and when. On a narrow screen what there is to say goes under the
 * title, which takes a second line before it is cut. Without a surface of its own: it goes into a `ListRow` or a `SettingsItem`.
 */
export function TaskLine(props: TaskLineProps) {
  const narrow = () => props.stacked || windowSize().width < 700;
  const says = () => (props.quiet || props.state === "done" || !props.state ? "" : taskStates()[props.state]?.[0] ?? "");
  /** Two lines: the title, and under it what there is to say. */
  const under = () => narrow() && !!(says() || props.note);
  // beside a long title it keeps a third of the line, so what waits or failed always says so
  const note = () => (
    <Text testID={props.noteTestID} style={{ ...(narrow() ? { minWidth: 0 } : { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: says() || props.note ? "34%" : 0 }), fontSize: textSize.note, lineHeight: 19, color: colors.muted, numberOfLines: 1 }}>
      <If when={says()}><Text style={{ color: taskStates()[props.state ?? ""]?.[1] ?? colors.muted }}>{says()}</Text></If>
      {[says() && props.note ? L(", ", "，") : "", props.note ?? ""].join("")}
    </Text>
  );
  const title = () => <Text style={{ flexShrink: 1, minWidth: 0, fontSize: textSize.body, lineHeight: 21, color: colors.text, numberOfLines: narrow() ? 2 : 1 }}>{props.title}</Text>;
  return (
    <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: narrow() ? "flex-start" : "center", gap: 10, paddingVertical: narrow() ? 6 : 0 }}>
      <View style={{ width: 16, height: 21, alignItems: "center", justifyContent: "center" }}><TaskMark state={props.state} /></View>
      <If when={narrow()} else={<View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "baseline", gap: 10 }}>{title()}{note()}</View>}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>{title()}<If when={under()}>{note()}</If></View>
      </If>
      <If when={props.time}><Text style={{ flexShrink: 0, fontSize: textSize.note, lineHeight: 21, color: colors.muted, fontVariant: ["tabular-nums"] }}>{props.time}</Text></If>
    </View>
  );
}

/** A task at work: its title and for how long, its steps, and who is at what. Without a surface of its own, as `TaskLine`. */
export function TaskCard(props: { title: string; time?: string; plan?: { state: "done" | "active" | "todo" }[]; note?: string; noteTestID?: string }) {
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
        <View style={{ height: 21, justifyContent: "center" }}><Indicator status="running" /></View>
        <Text style={{ flex: 1, minWidth: 0, fontSize: textSize.body, lineHeight: 21, fontWeight: "600", color: colors.text, numberOfLines: windowSize().width < 700 ? 2 : 1 }}>{props.title}</Text>
        <Text style={{ flexShrink: 0, fontSize: textSize.note, lineHeight: 21, color: colors.muted, fontVariant: ["tabular-nums"] }}>{props.time ?? ""}</Text>
      </View>
      <If when={props.plan?.length}><StepBar plan={props.plan!} /></If>
      <If when={props.note}><Text testID={props.noteTestID} style={{ fontSize: textSize.note, lineHeight: 19, color: colors.muted, numberOfLines: 1 }}>{props.note}</Text></If>
    </View>
  );
}

/** The surface of a task's card in a list. */
export const taskCardBox = () => ({ flexDirection: "row", alignItems: "stretch", paddingHorizontal: 18, paddingVertical: 15, backgroundColor: colors.surface } as const);
