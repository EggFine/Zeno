import type { JSX, ScrollRef, ViewStyle } from "nsh";
import { effect, platform, reduceMotion, Scroll, signal, Text, untracked, View } from "nsh";
import { Tab, Tabs } from "nsh/base";
import { L, lang } from "../state/i18n";
import { selectedGlass } from "./glass";
import { Spinner } from "./index";
import { alpha, colors, focusRing, isDark } from "./theme";
import { corner, duration, eases, fill, textSize } from "./tokens";

/** The groove the thumb runs in. `glass`: on a glass sheet, which draws its own edges. */
export const segmentTrack = (glass = false): ViewStyle => glass
  ? { backgroundColor: alpha(colors.text, fill.rest), borderWidth: 0, borderColor: "transparent" }
  : { backgroundColor: isDark() ? "rgba(255,255,255,0.045)" : "rgba(15,23,42,0.045)", borderWidth: 1, borderColor: isDark() ? "rgba(255,255,255,0.11)" : "rgba(15,23,42,0.07)" };

export type Segment<T extends string> = { value: T; label: string; count?: number; /** Something runs in it. */ busy?: boolean; testID?: string };

/**
 * One of a few, all in view: a grey groove with a white thumb on the one picked. It is the app's one look for a switch
 * between views, a filter and a short choice (a picked row of a list takes `pickedFill`).
 *
 * The thumb is `nsh/base`'s indicator: the core moves it to another tab with a short spring, and puts it there at once with
 * reduced motion. The labels keep their places meanwhile: each is as wide as its bold self from the start, and only its
 * color changes over time.
 *
 * Corners are concentric, border-box: a track 30 high with a 1 pt edge and 2 pt of padding holds a thumb 24 high, 12 round.
 */
export function Segmented<T extends string>(props: {
  options: readonly Segment<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: "small" | "regular";
  fill?: boolean;
  glass?: boolean;
  /** More than may fit: as wide as its labels, in a row that scrolls sideways this far past the text on both sides, the one picked in sight. */
  bleed?: number;
  /** What the choice is for, as screen readers say it. */
  accessibilityLabel?: string;
  testID?: string;
}) {
  const pointer = platform.idiom === "desktop" || platform.idiom === "mac";
  const scrolls = props.bleed !== undefined;
  const spread = !scrolls && (!pointer || !!props.fill);
  const border = props.glass ? 0 : 1;
  const inset = props.glass ? 3 : 2;
  const height = props.glass ? 44 : pointer ? (props.size === "small" ? 28 : 30) : props.size === "small" ? 34 : 38;
  const itemHeight = height - border * 2 - inset * 2;
  const thumbRadius = itemHeight / 2;
  const offset = border + inset;
  const places = new Map<T, { x: number; width: number }>();
  const placed = signal(0);

  const bar = () => (
    <Tabs
      testID={scrolls ? undefined : props.testID}
      orientation="horizontal"
      accessibilityLabel={props.accessibilityLabel}
      style={{
        height,
        flexDirection: "row",
        alignItems: "center",
        alignSelf: spread ? "stretch" : "flex-start",
        padding: inset,
        gap: 2,
        borderRadius: height / 2,
        borderCurve: "circular",
        ...segmentTrack(props.glass),
      }}
      indicatorStyle={{ top: offset, bottom: offset, borderRadius: thumbRadius, borderCurve: "circular", ...selectedGlass() }}
    >
      <Each of={props.options} key={(o) => o.value}>
        {(option) => {
          const active = () => props.value === option().value;
          return (
            <Tab
              testID={option().testID}
              accessibilityLabel={option().count ? `${option().label}${L(", ", "，")}${option().count}` : option().label}
              selected={active()}
              hitSlop={pointer ? 0 : { top: (44 - itemHeight) / 2, bottom: (44 - itemHeight) / 2, left: 0, right: 0 }}
              onPress={() => {
                if (option().value !== props.value) props.onChange(option().value);
              }}
              onLayout={scrolls ? ({ bounds }) => { places.set(option().value, { x: bounds.origin.x, width: bounds.size.width }); placed.update((n) => n + 1); } : undefined}
              hoverStyle={active() ? undefined : { backgroundColor: colors.glassHover }}
              focusVisibleStyle={focusRing(0, true)}
              style={{
                ...(spread ? { flexGrow: 1, flexShrink: 1, minWidth: 0, paddingHorizontal: 6 } : { paddingHorizontal: pointer ? 11 : 12 }),
                height: itemHeight,
                borderRadius: thumbRadius,
                borderCurve: "circular",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: spread && pointer ? 4 : 5,
                cursor: "default",
                ...eases("background-color"),
              }}
            >
              <If when={option().busy}><Spinner size={10} tint={colors.info} /></If>
              <SteadyLabel text={option().label} on={active()} size={props.glass ? textSize.body : pointer || props.size === "small" ? textSize.small : textSize.note} color={props.glass || active() ? colors.text : colors.muted} />
              <If when={option().count !== undefined && option().count! > 0}>
                <Text style={{ fontSize: textSize.small, fontWeight: "500", color: active() ? colors.muted : colors.faint, fontVariant: ["tabular-nums"], ...eases("color") }}>{option().count}</Text>
              </If>
            </Tab>
          );
        }}
      </Each>
    </Tabs>
  );
  if (!scrolls) return bar();

  let scroll: ScrollRef | undefined;
  const room = signal(0), length = signal(0);
  /** What was last brought into sight, and until when its places may still be coming in: later a row that changes stays where the owner left it. */
  let shown = "", until = 0;
  effect(() => {
    placed();
    const most = length() - room(), p = places.get(props.value), what = `${props.value} ${room()} ${lang()}`;
    if (what !== shown) { shown = what; until = Date.now() + 300; }
    if (room() && p && Date.now() < until) scroll?.scrollTo({ x: Math.max(0, Math.min(most, props.bleed! + p.x + p.width / 2 - room() / 2)), animated: !untracked(reduceMotion) });
  });
  return (
    <Scroll testID={props.testID} ref={(r) => { scroll = r; }} horizontal scrollbar={false} fadingEdgeLength={16} onLayout={({ bounds }) => room.set(bounds.size.width)} style={{ flexGrow: 0, marginHorizontal: -props.bleed! }}>
      <View onLayout={({ bounds }) => length.set(bounds.size.width)} style={{ flexDirection: "row", paddingHorizontal: props.bleed! }}>{bar()}</View>
    </Scroll>
  );
}

/** A label as wide as its bold self, bold or not, which an unseen bold one holds open: picking it moves nothing beside it. The tab says its name itself, or it would be heard twice. */
function SteadyLabel(props: { text: string; on: boolean; size: number; color: string }) {
  return (
    <View style={{ flexShrink: 0 }}>
      <Text accessibilityElementsHidden style={{ numberOfLines: 1, fontSize: props.size, fontWeight: "600", opacity: 0 }}>{props.text}</Text>
      <View style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ numberOfLines: 1, fontSize: props.size, fontWeight: props.on ? "600" : "500", color: props.color, ...eases("color") }}>{props.text}</Text>
      </View>
    </View>
  );
}

/**
 * The same groove and thumb around choices of their own kind, all as wide: a menu's radio items, which the menu's keys
 * move between and `Tabs` cannot hold. `at` is the picked one's place among the `of` children.
 */
export function SegmentGroove(props: { at: number; of: number; gap: number; children: JSX.Element }) {
  const track = signal({ width: 0, height: 0 });
  const inset = props.gap;
  const each = () => (track().width - 2 - inset * 2 - props.gap * (props.of - 1)) / props.of;
  return (
    <View onLayout={({ bounds }) => track.set(bounds.size)} style={{ flexDirection: "row", gap: props.gap, padding: inset, borderRadius: corner.round, borderCurve: "circular", ...segmentTrack() }}>
      <If when={track().width && props.at >= 0}>
        <View style={{ position: "absolute", left: inset, top: inset, width: each(), height: track().height - 2 - inset * 2, borderRadius: corner.round, borderCurve: "circular", pointerEvents: "none", ...selectedGlass(), transform: [{ translateX: props.at * (each() + props.gap) }], ...eases("transform", duration.move) }} />
      </If>
      {props.children}
    </View>
  );
}
