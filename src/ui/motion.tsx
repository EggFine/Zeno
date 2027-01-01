/** What comes, goes, changes and opens: the few movements the app has, each over once it has said what happened. None holds up a press. */
import { type Accessor, type AnimatedValue, cleanup, createAnimatedValue, effect, type JSX, reduceMotion, signal, untracked, View, type ViewRef, type ViewStyle } from "nsh";
import { colors } from "./theme";
import { curve, duration, glide } from "./tokens";

/**
 * Something that comes and goes over the page: it fades in, rising `rise` points, and fades out, still showing what it
 * showed last; a press goes through it by then. What is there from the start is simply there.
 * Render it while `value()`, with `look()` in its style.
 */
export function fading<T>(when: () => T | null | undefined | false, rise = 0) {
  const first = untracked(when) || null;
  const last = signal<T | null>(first);
  const seen = createAnimatedValue(first ? 1 : 0), lift = createAnimatedValue(0);
  let up = !!first, gone: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(gone));
  effect(() => {
    const next = when() || null;
    untracked(() => {
      if (next) {
        clearTimeout(gone);
        last.set(next);
        if (up) return;
        up = true;
        if (rise) { lift.set(rise); glide(lift, 0, duration.move); }
        glide(seen, 1);
      } else if (up) {
        up = false;
        glide(seen, 0, duration.quick, "out");
        if (reduceMotion()) last.set(null);
        else gone = setTimeout(() => last.set(null), duration.quick);
      }
    });
  });
  return {
    value: (): T | null => when() || last(),
    look: (): ViewStyle => ({ opacity: seen, ...(rise ? { transform: [{ translateY: lift }] } : {}), ...(when() ? {} : { pointerEvents: "none" as const }) }),
  };
}

/**
 * One thing at a time in a frame that stays. As another takes its place, the old one fades out and then the new one in,
 * which takes presses from the first moment; what is below the frame moves to its new place evenly.
 */
export function Swap<T>(props: { value: T; id: (value: T) => string; /** `to` is `from` read further, not another thing: it is there at once. */ same?: (from: T, to: T) => boolean; testID?: string; style?: ViewStyle; /** `left`: it is the one on its way out. */ children: (value: Accessor<T>, left: Accessor<boolean>) => JSX.Element }) {
  type Shown = { n: number; id: string; last: T; seen: AnimatedValue };
  let count = 0;
  const made = (value: T, seen: number): Shown => ({ n: count++, id: props.id(value), last: value, seen: createAnimatedValue(seen) });
  /** The one that is there, then the one just left. */
  const shown = signal<Shown[]>([made(untracked(() => props.value), 1)]);
  const still = signal(true);
  let frame: ViewRef | undefined, comes: ReturnType<typeof setTimeout> | undefined, there: typeof comes;
  const stop = () => { clearTimeout(comes); clearTimeout(there); };
  cleanup(stop);
  effect(() => {
    const value = props.value;
    untracked(() => {
      const old = shown()[0]!;
      if (old.id === props.id(value)) { old.last = value; return; }
      stop();
      if (reduceMotion() || props.same?.(old.last, value)) { still.set(true); shown.set([made(value, 1)]); return; }
      const now = made(value, 0);
      frame?.animateLayout({ type: "bezier", bezier: curve.in, duration: duration.move });
      still.set(false);
      shown.set([now, old]);
      glide(old.seen, 0, duration.quick, "out");
      comes = setTimeout(() => glide(now.seen, 1), duration.quick); // once the old one is gone: two texts over each other read as neither
      there = setTimeout(() => { still.set(true); shown.set([now]); }, duration.quick + duration.settle); // after the last frame, not in the middle of it
    });
  });
  return (
    <View testID={props.testID} ref={(r: ViewRef) => { frame = r; }} style={{ ...props.style, ...(still() ? {} : { overflow: "hidden" as const }) }}>
      <Each of={shown()} key={(s) => s.n}>
        {(s) => {
          const me = untracked(s), left = () => shown()[0] !== me;
          return (
            <View accessibilityElementsHidden={left()} style={{ opacity: me.seen, ...(left() ? { position: "absolute" as const, left: 0, right: 0, top: 0, pointerEvents: "none" as const } : {}) }}>
              {props.children(() => { const v = props.value; return props.id(v) === me.id ? v : me.last; }, left)}
            </View>
          );
        }}
      </Each>
    </View>
  );
}

/** Until when a block is opening or closing. Each moves what is around it, so a second one meanwhile opens at once. */
let moving = 0;
/** The change of this turn opens or closes `block`: what it pushes moves with it. Returns how long that takes, 0 when it is at once. */
export function unfold(block: ViewRef | undefined, open: boolean): number {
  if (!block || untracked(reduceMotion) || Date.now() < moving) return 0;
  const ms = open ? duration.move : duration.settle;
  moving = Date.now() + ms;
  block.animateLayout({ type: "bezier", bezier: curve.in, duration: ms });
  return ms;
}

/** What opens under a row: the rows below make room as it comes to light from its top edge, and close over it again. It is not in the page while it is closed. */
export function Fold(props: { open: boolean; /** The gap of the column it is in, which it does not take up while it is closed. */ gap?: number; children: JSX.Element }) {
  let shown = untracked(() => props.open), block: ViewRef | undefined, gone: ReturnType<typeof setTimeout> | undefined;
  /** Its content is cut off at its edge only while it moves: a row dragged out of it stays whole. */
  const made = signal(shown), still = signal(true);
  cleanup(() => clearTimeout(gone));
  effect(() => {
    const open = props.open;
    untracked(() => {
      if (open === shown) return;
      shown = open;
      clearTimeout(gone);
      const ms = unfold(block, open);
      still.set(!ms);
      if (open || !ms) made.set(open);
      if (ms) gone = setTimeout(() => { still.set(true); made.set(open); }, ms);
    });
  });
  return (
    <View ref={(r: ViewRef) => { block = r; }} accessibilityElementsHidden={!props.open} style={{ ...(props.open && still() ? {} : { overflow: "hidden" as const }), ...(props.open ? {} : { height: 0, marginTop: -(props.gap ?? 0), pointerEvents: "none" as const }) }}>
      <If when={made()}><View style={{ flexShrink: 0 }}>{props.children}</View></If>
    </View>
  );
}

/**
 * The first read of a page: as it ends, the places that stood for the content fade out over it and it fades in, without
 * moving. Once only: a page that was there from the start, or that reads again, just shows. Show the places while
 * `places()`, with `left()` in the style around them, and give the content `opacity: content`; where the content draws
 * them itself (a list while it is empty), `within`, and only the content fades in.
 */
export function firstRead(reading: () => boolean, within = false) {
  let waits = untracked(reading);
  const content = createAnimatedValue(waits && !within ? 0 : 1), seen = createAnimatedValue(1), stay = signal(waits && !within);
  let gone: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(gone));
  effect(() => {
    const still = reading();
    untracked(() => {
      if (still || !waits) return;
      waits = false;
      if (within && !reduceMotion()) content.set(0);
      glide(content, 1);
      if (within) return;
      if (reduceMotion()) { stay.set(false); return; }
      glide(seen, 0);
      gone = setTimeout(() => stay.set(false), duration.settle);
    });
  });
  return {
    content,
    places: () => reading() || stay(),
    left: (): ViewStyle => (reading() ? {} : { position: "absolute", left: 0, right: 0, top: 0, opacity: seen, pointerEvents: "none" }),
  };
}

/** One part of a bar of steps. Reached while it is on screen, it fills from its left end; what was reached before is simply full. */
export function StepPart(props: { on: boolean; height: number }) {
  let was = untracked(() => props.on), full: ReturnType<typeof setTimeout> | undefined;
  const fill = signal<AnimatedValue | null>(null);
  cleanup(() => clearTimeout(full));
  effect(() => {
    const on = props.on;
    untracked(() => {
      if (on === was) return;
      was = on;
      clearTimeout(full);
      if (!on || reduceMotion()) { fill.set(null); return; }
      const v = createAnimatedValue(0);
      fill.set(v);
      glide(v, 1, duration.move);
      full = setTimeout(() => fill.set(null), duration.move);
    });
  });
  return (
    <View style={{ flex: 1, height: props.height, borderRadius: 3, backgroundColor: props.on && !fill() ? colors.text : colors.track, ...(fill() ? { overflow: "hidden" as const } : {}) }}>
      <If when={fill()}>{(v) => <View testID="step-fill" style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: colors.text, transformOrigin: "left", transform: [{ scaleX: v() }] }} />}</If>
    </View>
  );
}
