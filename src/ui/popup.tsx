// The popup families' one surface and the motion they come in with.
import type { JSX, MotionSpec, ViewStyle } from "nsh";
import { createMotion, View } from "nsh";
import { finish } from "./theme";
import { corner, curve, duration } from "./tokens";

/** The side of its trigger a popup is on. */
export type PopupSide = "top" | "bottom" | "left" | "right";

/**
 * The surface every anchored popup shares (menus, popovers, a select's
 * list): the floating tier, one edge, a soft shadow, 10-point corners and
 * 4 points around its rows (Design Guides, "Surfaces and elevation").
 */
export const popupSurface = (): ViewStyle => ({ borderRadius: corner.control, borderWidth: 1, padding: 4, ...finish.menu });

/** Where a popup grows from: the edge that faces its trigger. */
const origins: Record<PopupSide, string> = { bottom: "top", top: "bottom", left: "right", right: "left" };

/**
 * How a popup comes in, as shadcn/ui's popups do (`fade-in-0 zoom-in-95
 * slide-in-from-*`): it fades up from nothing,
 * grows from 96 % and slides the last `distance` points out of its
 * trigger's edge, decelerating into place. Reduced motion lands it at once.
 */
export function popIn(side: PopupSide = "bottom", distance = 4): MotionSpec {
  const away = side === "top" || side === "left" ? distance : -distance;
  const axis = side === "top" || side === "bottom" ? "translateY" : "translateX";
  return {
    duration: duration.settle,
    easing: curve.in,
    keyframes: { opacity: [0, 1], scale: [0.96, 1], [axis]: [away, 0] },
  };
}

/**
 * A popup's surface that comes in with `popIn` each time it is made: the
 * content of a `Popover`, a `Menu` or a `Submenu`, which make it on every
 * opening. The look is `class` and `style` (the popup's own box keeps
 * none, so the shadow stays in register with the moving panel); `side` is
 * the trigger's side it opens on.
 */
export function PopIn(props: { side?: PopupSide; class?: string; style?: ViewStyle; children: JSX.Element }) {
  const m = createMotion({ enter: popIn(props.side) });
  return (
    <View class={props.class} style={[props.style ?? null, { transformOrigin: origins[props.side ?? "bottom"], ...m.style }]}>
      {props.children}
    </View>
  );
}
