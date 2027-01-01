/**
 * A few things in the order they are tried: what stands above the line is used, top first, and what stands below it is
 * not. A row is dragged by its grip (a pointer takes it anywhere), from one side of the line to the other as well. The
 * same can be done without dragging: a press puts one on the list or opens its settings, the cross takes it off, and the
 * arrow keys or a screen reader's actions move it.
 */
import type { JSX, ViewRef } from "nsh";
import { batch, createAnimatedValue, PanResponder, reduceMotion, signal, Text, untracked, View } from "nsh";
import { Icon } from "./icons";
import { cardEdge } from "./settings";
import { alpha, colors, isDark } from "./theme";
import { corner, duration, touch, textSize, controlFont } from "./tokens";

/** The line between the two, and the words that stand for an empty list. */
const LINE = "·line", NONE = "·none";

/** The rows from top to bottom, for the ones used. */
export const rowsOf = (known: readonly string[], used: readonly string[]): string[] =>
  [...(used.length ? used : [NONE]), LINE, ...known.filter((id) => !used.includes(id))];

/** What is used once the row `id` is let go `dy` from its place: past the middle of another row it takes that row's
 *  place, and past the line it goes on the list or off it. `least` of them stay. */
export function dropped(rows: readonly string[], height: (id: string) => number, id: string, dy: number, least = 1): string[] {
  const from = rows.indexOf(id), line = rows.indexOf(LINE);
  let to = from, gone = 0;
  for (let i = from + 1; i < rows.length && dy > gone + height(rows[i]!) / 2; i++) { gone += height(rows[i]!); to = i; }
  gone = 0;
  for (let i = from - 1; i >= 0 && -dy > gone + height(rows[i]!) / 2; i--) { gone += height(rows[i]!); to = i; }
  const next = rows.filter((x) => x !== id);
  next.splice(to, 0, id);
  const used = next.slice(0, next.indexOf(LINE)).filter((x) => x !== NONE);
  return used.length < least ? rows.slice(0, line).filter((x) => x !== NONE) : used;
}

/** How far each row's top is from the first's. */
function tops(rows: readonly string[], height: (id: string) => number): Map<string, number> {
  const out = new Map<string, number>();
  let y = 0;
  for (const id of rows) { out.set(id, y); y += height(id); }
  return out;
}

export interface OrderListProps {
  /** What the order is of, for a screen reader. */
  label: string;
  testID: string;
  /** Everything that can be on the list. */
  known: readonly string[];
  /** Those on it, first choice first. */
  order: readonly string[];
  /** Saves another order; the list goes back to `order` once it is done. */
  onOrder: (order: string[]) => Promise<unknown>;
  /** How many have to stay on it (1 by default). */
  least?: number;
  name: (id: string) => string;
  /** The line under a name. */
  detail?: (id: string) => string;
  /** What a press of a row on the list opens under it. */
  settings?: (id: string) => JSX.Element;
  /** The words over what is not used, and those in place of an empty list. */
  rest: string;
  none?: string;
  /** What a screen reader calls the actions. */
  words: { drag: (name: string) => string; up: string; down: string; add: (name: string) => string; remove: (name: string) => string };
}

export function OrderList(props: OrderListProps) {
  const least = () => props.least ?? 1;
  /** An order just made here, until it is saved. */
  const mine = signal<string[] | null>(null);
  let saves = 0;
  /** The order while a row is held: what is saved elsewhere meanwhile must not move the rows under the finger. */
  const frozen = signal<string[] | null>(null);
  const used = () => frozen() ?? mine() ?? props.order;
  const rows = () => rowsOf(props.known, used());
  const open = signal("");
  const dragged = signal("");
  /** The row held last: over the others until it has settled. */
  const top = signal("");
  const heights = new Map<string, number>();
  const height = (id: string) => heights.get(id) ?? (id === LINE ? 30 : touch ? 62 : 52);
  const at = new Map<string, ReturnType<typeof createAnimatedValue>>();
  /** How far a row is drawn from its place. */
  const shift = (id: string) => at.get(id) ?? at.set(id, createAnimatedValue(0)).get(id)!;
  /** The order the held row would make if let go now: the other rows have made room for it, and the numbers say it. */
  const would = signal<string[] | null>(null);

  function save(next: string[]) {
    if (next.join() === untracked(used).join()) return;
    const mark = ++saves;
    mine.set(next);
    void props.onOrder(next).catch(() => {}).then(() => { if (mark === saves) mine.set(null); });
  }
  // nothing else changes the list while a row is held: letting go saves the order as it was picked up
  const move = (id: string, by: number) => {
    if (untracked(dragged)) return;
    const list = [...untracked(used)], i = list.indexOf(id), to = i + by;
    if (i < 0 || to < 0 || to >= list.length) return;
    list.splice(i, 1);
    list.splice(to, 0, id);
    save(list);
  };
  const add = (id: string) => { if (!untracked(dragged)) save([...untracked(used), id]); };
  const remove = (id: string) => { if (!untracked(dragged) && untracked(used).length > least()) { if (untracked(open) === id) open.set(""); save(untracked(used).filter((x) => x !== id)); } };

  /** The other rows make room for where the dragged one would land. */
  const makeRoom = (next: string[]) => {
    would.set(next);
    const id = untracked(dragged), now = untracked(rows), was = tops(now, height), will = tops(rowsOf(props.known, next), height);
    for (const row of now) if (row !== id) {
      const to = will.has(row) ? will.get(row)! - was.get(row)! : 0;
      if (untracked(reduceMotion)) shift(row).set(to);
      else void shift(row).timing(to, { duration: duration.settle });
    }
  };
  const release = (dy: number, keep: boolean) => {
    const id = untracked(dragged);
    if (!id) return;
    const now = untracked(rows), next = (keep && untracked(would)) || [...untracked(used)];
    // the rows take their new places, and each is drawn where it was until now: only the one let go still has a way to go
    const left = tops(now, height).get(id)! + dy - tops(rowsOf(props.known, next), height).get(id)!;
    batch(() => {
      for (const row of now) shift(row).set(0);
      save(next);
      frozen.set(null);
      would.set(null);
      dragged.set("");
    });
    if (!untracked(reduceMotion)) { shift(id).set(left); void shift(id).timing(0, { duration: duration.settle }); }
  };
  const hold = (id: string, anywhere: boolean) => PanResponder.create({
    onStartShouldSetPanResponder: () => !anywhere,
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4,
    onPanResponderGrant: () => { if (untracked(dragged)) return; if (untracked(open) === id) open.set(""); const now = [...untracked(used)]; batch(() => { frozen.set(now); would.set(now); top.set(id); dragged.set(id); }); },
    onPanResponderMove: (_, g) => {
      if (untracked(dragged) !== id) return;
      shift(id).set(g.dy);
      const next = dropped(untracked(rows), height, id, g.dy, least());
      if (next.join() !== untracked(would)?.join()) makeRoom(next);
    },
    onPanResponderRelease: (_, g) => { if (untracked(dragged) === id) release(g.dy, true); },
    onPanResponderTerminate: (_, g) => { if (untracked(dragged) === id) release(g.dy, false); },
    onPanResponderTerminationRequest: () => false,
  }).panHandlers;

  const row = (id: string) => {
    const on = () => used().includes(id), place = () => used().indexOf(id), held = () => dragged() === id;
    /** The number it shows: its place once the held row is let go, none for one on its way off the list. */
    const nth = () => (would() ?? used()).indexOf(id) + 1;
    const canLeave = () => on() && used().length > least();
    let grip: ViewRef | undefined;
    const testID = (what: string) => `${props.testID}-${what}-${id}`;
    const press = () => { if (!on()) add(id); else if (props.settings) open.set(open() === id ? "" : id); };
    return (
      <View style={{ borderRadius: corner.item, borderCurve: "continuous", overflow: "hidden",
        backgroundColor: on() ? (held() ? colors.raised : alpha(colors.text, isDark() ? 0.07 : 0.045)) : held() ? colors.raised : "transparent",
        borderWidth: 1, borderStyle: on() || held() ? "solid" : "dashed", borderColor: on() && !held() ? "transparent" : alpha(colors.text, isDark() ? 0.18 : 0.14),
        ...(held() ? { boxShadow: "0 6px 18px rgba(0,0,0,0.22)" } : {}) }}>
        <View {...(touch ? {} : hold(id, true))} style={{ flexDirection: "row", alignItems: "center", minHeight: touch ? 54 : 44, paddingRight: 6 }}>
          <View
            {...hold(id, false)}
            testID={testID("grip")}
            focusable
            role="button"
            accessibilityLabel={props.words.drag(props.name(id))}
            accessibilityActions={[...(place() > 0 ? [{ name: "up", label: props.words.up }] : []), ...(on() && place() < used().length - 1 ? [{ name: "down", label: props.words.down }] : []),
              ...(on() ? (canLeave() ? [{ name: "remove", label: props.words.remove(props.name(id)) }] : []) : [{ name: "add", label: props.words.add(props.name(id)) }])]}
            onAccessibilityAction={({ actionName }) => actionName === "up" ? move(id, -1) : actionName === "down" ? move(id, 1) : actionName === "remove" ? remove(id) : actionName === "add" ? add(id) : undefined}
            ref={(r) => { grip = r; }}
            captureKeys={["up", "down"]}
            onKeyDown={(e) => {
              if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
              move(id, e.key === "ArrowUp" ? -1 : 1);
              setTimeout(() => grip?.focus(), 0); // a browser lets go of the focus of what moves in its page
            }}
            style={{ alignSelf: "stretch", width: touch ? 44 : 32, alignItems: "center", justifyContent: "center", cursor: held() ? "grabbing" : "grab" }}
          >
            <Icon name="grip" size={touch ? 18 : 15} tint={held() ? colors.text : colors.faint} />
          </View>
          <View
            testID={testID("row")}
            role={on() && !props.settings ? undefined : "button"}
            accessibilityLabel={on() ? [String(place() + 1), props.name(id), props.detail?.(id)].filter(Boolean).join(", ") : props.words.add(props.name(id))}
            accessibilityState={on() && props.settings ? { expanded: open() === id } : undefined}
            onPress={on() && !props.settings ? undefined : press}
            style={{ flex: 1, minWidth: 0, alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 7, cursor: "default" }}
          >
            <If when={on() || nth() > 0}>
              <View style={{ width: 20, height: 20, borderRadius: corner.round, backgroundColor: nth() === 1 ? colors.text : alpha(colors.text, isDark() ? 0.14 : 0.1), alignItems: "center", justifyContent: "center" }}>
                <Text testID={testID("place")} style={{ fontSize: textSize.small, fontWeight: "600", color: nth() === 1 ? colors.background : colors.text }}>{nth() ? String(nth()) : ""}</Text>
              </View>
            </If>
            <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
              <Text style={{ fontSize: controlFont, fontWeight: on() ? "600" : "400", color: on() ? colors.text : colors.muted, numberOfLines: 1 }}>{props.name(id)}</Text>
              <If when={on() && props.detail?.(id)}>
                <Text testID={testID("detail")} style={{ fontSize: textSize.small, lineHeight: 16, color: colors.muted, numberOfLines: 1 }}>{props.detail!(id)}</Text>
              </If>
            </View>
            <If when={on() && props.settings}><Icon name={open() === id ? "chevron-up" : "chevron-down"} size={13} tint={colors.faint} /></If>
          </View>
          <If when={canLeave() || !on()} else={<View style={{ width: 6 }} />}>
            <View testID={testID(on() ? "remove" : "add")} role="button" accessibilityLabel={on() ? props.words.remove(props.name(id)) : props.words.add(props.name(id))}
              onPress={() => (on() ? remove(id) : add(id))} hoverStyle={{ backgroundColor: colors.glassHover }} activeStyle={{ backgroundColor: colors.glassPressed }}
              style={{ width: touch ? 44 : 28, height: touch ? 44 : 28, borderRadius: corner.round, alignItems: "center", justifyContent: "center", cursor: "default" }}>
              <Icon name={on() ? "close" : "plus"} size={touch ? 16 : 14} tint={on() ? colors.faint : colors.info} />
            </View>
          </If>
        </View>
        <If when={on() && open() === id && !held()}>
          <View testID={testID("settings")} style={{ borderTopWidth: 0.5, borderColor: cardEdge(), paddingBottom: 2 }}>{untracked(() => props.settings!(id))}</View>
        </If>
      </View>
    );
  };

  return (
    <View testID={props.testID} accessibilityLabel={props.label}>
      <Each of={rows()} key={(id) => id}>
        {(id) => {
          const me = untracked(id);
          return (
            <View onLayout={({ bounds }) => { heights.set(me, bounds.size.height); }} style={{ paddingVertical: me === LINE ? 0 : 3, zIndex: top() === me ? 2 : 0, transform: [{ translateY: shift(me) }] }}>
              {me === LINE ? (
                <Text testID={`${props.testID}-rest`} style={{ paddingTop: 10, paddingBottom: 4, paddingHorizontal: 4, fontSize: textSize.small, lineHeight: 16, color: colors.muted }}>{props.rest}</Text>
              ) : me === NONE ? (
                <View testID={`${props.testID}-none`} style={{ minHeight: touch ? 54 : 44, justifyContent: "center", paddingHorizontal: 12, paddingVertical: 7, borderRadius: corner.item, backgroundColor: alpha(colors.text, isDark() ? 0.07 : 0.045) }}>
                  <Text style={{ fontSize: textSize.small, lineHeight: 18, color: colors.muted }}>{props.none}</Text>
                </View>
              ) : row(me)}
            </View>
          );
        }}
      </Each>
    </View>
  );
}
