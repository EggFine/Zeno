/**
 * A phone's tabs, side by side in the order of the bar at their foot: a finger swipes to the next one, and one picked
 * in the bar slides in from its own side. The pages move in the platform's own paging scroll view, so they follow the
 * finger without waiting for the app, a table or a row of pictures inside a page scrolls before the pages do, and the
 * system's back gesture at the screen's edge stays the system's.
 */
import { cleanup, effect, type JSX, reduceMotion, Scroll, type ScrollRef, signal, untracked, View, windowSize } from "nsh";
import { touch } from "./tokens";

/** How long the page shown has the app to itself before the ones beside it are made, one at a time. */
const MAKE_AFTER = 400;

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
  /** The finger, or the glide after it, moves the pages. */
  let swiped = false;
  const made = signal<readonly number[]>([heading]);
  const make = (...at: number[]) => {
    const more = at.filter((i) => i >= 0 && i < props.tabs.length && !untracked(made).includes(i));
    if (more.length) made.set([...untracked(made), ...more]);
  };
  const go = (animated: boolean) => pager?.scrollTo({ x: heading * untracked(width), animated });
  effect(() => {
    const i = index();
    if (i === heading) return;
    heading = i;
    swiped = false;
    make(i);
    go(touch && !untracked(reduceMotion) && !untracked(props.still));
  });
  // the others, nearest first, once the one shown is there: a swipe then finds its page waiting
  effect(() => {
    const at = index(), left = props.tabs.map((_, i) => i).filter((i) => !made().includes(i)).sort((a, b) => Math.abs(a - at) - Math.abs(b - at));
    if (!left.length || !props.ready()) return;
    const t = setTimeout(() => make(left[0]!), MAKE_AFTER);
    cleanup(() => clearTimeout(t));
  });
  const drag = () => { swiped = true; make(heading - 1, heading + 1); };
  return (
    <Scroll
      testID="tab-pager"
      ref={(r) => { pager = r; }}
      horizontal
      pagingEnabled
      bounces={false}
      scrollbar={false}
      scrollable={touch}
      contentOffset={{ x: heading * untracked(width) }}
      keyboardDismissMode="on-drag"
      // the pages' own views say what a tap does to the keyboard
      keyboardShouldPersistTaps="always"
      onLayout={({ bounds }) => {
        const w = bounds.size.width;
        if (w <= 0 || w === untracked(width)) return;
        width.set(w);
        // a phone turned, a window resized: the same tab, at its new place
        setTimeout(() => go(false), 0);
      }}
      onScrollDragStart={drag}
      onScrollDragEnd={drag}
      onScroll={({ offset }) => {
        if (!swiped) return;
        const i = Math.max(0, Math.min(props.tabs.length - 1, Math.round(offset.x / untracked(width))));
        if (i === heading) return;
        heading = i;
        make(i);
        props.onAt(props.tabs[i]!);
      }}
      onScrollEnd={({ offset }) => {
        swiped = false;
        if (Math.abs(offset.x - heading * untracked(width)) > 1) go(false);
      }}
      style={{ flex: 1 }}
    >
      <View style={{ flexDirection: "row", height: "100%" }}>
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
