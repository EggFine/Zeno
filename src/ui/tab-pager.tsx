/**
 * A phone's tabs, side by side in the order of the bar at their foot: a finger swipes to the next one, and one picked
 * in the bar slides in from its own side. The pages move in the platform's own paging scroll view, so they follow the
 * finger without waiting for the app, a table or a row of pictures inside a page scrolls before the pages do, and the
 * system's back gesture at the screen's edge stays the system's.
 */
import { cleanup, effect, type JSX, reduceMotion, Scroll, type ScrollRef, signal, untracked, View, windowSize } from "nsh";

/** How long the page shown has the app to itself before the ones beside it are made, one at a time. */
const MAKE_AFTER = 400;
/** How far a finger goes sideways before it is no tap, as the platforms have it. */
const SIDEWAYS = 10;

export function TabPager<T>(props: {
  tabs: readonly T[];
  /** The tab shown. */
  at: () => T;
  /** A swipe went past the middle of another tab. */
  onAt: (tab: T) => void;
  /** The change of tab just made shows at once (a page over the tabs is what moves). */
  still: () => boolean;
  /** The tab shown has what it shows: time to make the others. */
  ready: () => boolean;
  background: (tab: T) => string;
  children: (tab: T) => JSX.Element;
}) {
  let pager: ScrollRef | undefined;
  const width = signal(windowSize().width);
  const index = () => Math.max(0, props.tabs.indexOf(props.at()));
  /** The tab the pager rests on or is on its way to. */
  let heading = untracked(index);
  /** Where it is, as it last said. */
  let x = heading * untracked(width);
  /** It is on its way to `heading` by itself, past the tabs between: until it is there, or a finger takes it. */
  let sent = false;
  const made = signal<readonly number[]>([heading]);
  const make = (...at: number[]) => {
    const more = at.filter((i) => i >= 0 && i < props.tabs.length && !untracked(made).includes(i));
    if (more.length) made.set([...untracked(made), ...more]);
  };
  let rest: ReturnType<typeof setTimeout> | undefined;
  /** How far it is from resting on a tab. */
  const off = () => Math.abs(x / untracked(width) - Math.round(x / untracked(width))) * untracked(width);
  const go = (animated: boolean) => {
    const to = heading * untracked(width);
    clearTimeout(rest);
    sent = Math.abs(x - to) > 1;
    pager?.scrollTo({ x: to, animated });
  };
  effect(() => {
    const i = index();
    if (i === heading) return;
    heading = i;
    make(i);
    // still gliding from a swipe, it is turned around on the way: a jump would be overrun by the rest of the glide
    go(off() > 1 || (!untracked(reduceMotion) && !untracked(props.still)));
  });
  /** A finger brought the tab nearest to where the pager is. */
  const turned = () => {
    const i = Math.max(0, Math.min(props.tabs.length - 1, Math.round(x / untracked(width))));
    if (i === heading) return;
    heading = i;
    make(i);
    props.onAt(props.tabs[i]!);
  };
  // What shows at rest is the tab, however the pager came there: a browser does not say when a finger takes it, and a
  // screen reader turns the page with none. Between two tabs it goes on to the one it was on its way to.
  const settle = () => {
    if (off() <= 1 || !sent) turned();
    sent = false;
    if (Math.abs(x - heading * untracked(width)) > 1) go(false);
  };
  cleanup(() => clearTimeout(rest));
  // the others, nearest first, once the one shown is there: a swipe then finds its page waiting
  effect(() => {
    const at = index(), left = props.tabs.map((_, i) => i).filter((i) => !made().includes(i)).sort((a, b) => Math.abs(a - at) - Math.abs(b - at));
    if (!left.length || !props.ready()) return;
    const t = setTimeout(() => make(left[0]!), MAKE_AFTER);
    cleanup(() => clearTimeout(t));
  });
  return (
    <Scroll
      testID="tab-pager"
      ref={(r) => { pager = r; }}
      horizontal
      pagingEnabled
      bounces={false}
      scrollbar={false}
      contentOffset={{ x: heading * untracked(width) }}
      keyboardDismissMode="on-drag"
      // the pages' own views say what a tap does to the keyboard
      keyboardShouldPersistTaps="always"
      onLayout={({ bounds }) => {
        const w = bounds.size.width;
        if (w <= 0 || Math.abs(w - untracked(width)) < 0.5) return;
        width.set(w);
        // a phone turned, a window resized: the same tab, at its new place
        sent = true;
        setTimeout(() => go(false), 0);
      }}
      onScrollDragStart={() => { sent = false; make(heading - 1, heading + 1); }}
      onScroll={({ offset, size }) => {
        clearTimeout(rest);
        x = offset.x;
        if (sent) { sent = Math.abs(x - heading * untracked(width)) > 1; return; }
        // its size is changing: where it is says nothing until it is laid out
        if (Math.abs(size.width - untracked(width)) < 1) turned();
      }}
      onScrollEnd={({ offset }) => { x = offset.x; clearTimeout(rest); rest = setTimeout(settle, 200); }}
      style={{ flex: 1 }}
    >
      <View
        // Past the first or the last tab nothing moves, and Android's scroll view then leaves the touch to what is under
        // the finger: a row as wide as the page would be pressed. A finger that went sideways presses nothing.
        onMoveShouldSetResponderCapture={(_, g) => Math.abs(g.dx) > SIDEWAYS && Math.abs(g.dx) > Math.abs(g.dy) && (g.dx > 0 ? index() === 0 : index() === props.tabs.length - 1)}
        style={{ flexDirection: "row", height: "100%" }}
      >
        {props.tabs.map((tab, i) => (
          <View testID={`tab-page-${i}`} accessibilityElementsHidden={index() !== i} importantForAccessibility={index() === i ? "auto" : "no-hide-descendants"}
            style={{ width: width(), height: "100%", overflow: "hidden", backgroundColor: props.background(tab) }}>
            <If when={made().includes(i)}>{untracked(() => props.children(tab))}</If>
          </View>
        ))}
      </View>
    </Scroll>
  );
}
