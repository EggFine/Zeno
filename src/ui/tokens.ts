/**
 * Zeno's design tokens: the one place for sizes, the corner-radius ladder, spacing, type and the floating glass.
 * Colors live in `theme.ts` (from `theme.json`); components in `controls.tsx` read only these.
 */
import type { AnimatedValue, TextStyle, ViewStyle } from "nsh";
import { LayoutAnimation, platform, reduceMotion, safeArea, untracked } from "nsh";
import { alpha, colors, isDark } from "./theme";
import { clearComposerGlass } from "./glass";

/** A touch screen: 44-point targets. */
export const touch = !(platform.idiom === "desktop" || platform.idiom === "mac");

/** The room at the foot of a page that reaches the foot of the screen: `least`, and clear of the home indicator where there is one. */
export const footRoom = (least: number) => (safeArea().bottom > 0 ? Math.max(least, safeArea().bottom + 16) : least);

/**
 * Sizes: one scale for every control, as gpui-kit's `Size`: a `md` control (a button, an icon button, a field, a
 * number input) is `control` high, a `sm` one `controlSm`, so any of them line up in a row. An icon button is a
 * square of its size's height.
 */
export const size = {
  text: touch ? 17 : 15,
  line: touch ? 26 : 24,
  small: touch ? 15 : 14,
  tiny: 13,
  field: touch ? 44 : 38,
  control: touch ? 44 : 36,
  controlSm: touch ? 36 : 30,
  /** The round close button of a dialog's header; on a touch screen it takes presses over `control`. */
  close: touch ? 32 : 28,
  /** A composer's round send button, and so the height of its one line of text. */
  send: touch ? 44 : 36,
  row: touch ? 44 : 40,
  bar: touch ? 56 : 60,
  /** The narrow column of pages at the window's left. */
  rail: 92,
  column: 760,
};

/**
 * The sizes of type (points), and the only ones in the interface: a title, a page's text, what is said about it, and the
 * smallest (times, counts, badges). `display` is a page's one large line. What is read at length (the conversation) has
 * its own, `size.text`. `backend/test/look.spec.ts` keeps numbers out of the pages.
 */
export const textSize = touch
  ? ({ small: 13, note: 14, body: 16, title: 20, display: 26 } as const)
  : ({ small: 12, note: 13.5, body: 15, title: 20, display: 26 } as const);

/**
 * The text of every control at the `md` size (a field, a number input, a search field, a button, a dropdown, a row of
 * settings): one size on the desktops. Phones keep fields at 16 pt, under which iOS zooms a focused field.
 */
export const controlFont = touch ? textSize.body : textSize.note;

/** The type of the controls themselves, each with its line height: a label never sets its own. */
export const font = { key: textSize.small, badge: textSize.small, xs: textSize.small, sm: controlFont, md: textSize.body, lg: textSize.title } as const;
export const leading = touch
  ? ({ key: 16, badge: 16, xs: 18, sm: 21, md: 22, lg: 25 } as const)
  : ({ key: 16, badge: 16, xs: 16, sm: 19, md: 22, lg: 25 } as const);

/** What moves with a control's size: its height, side padding, gaps, glyph and type. Shared by every control. */
export const controlMetrics = (sm: boolean) =>
  sm
    ? { height: size.controlSm, padX: 12, gap: 5, icon: 14, font: font.xs, line: leading.xs }
    : { height: size.control, padX: 16, gap: 7, icon: 16, font: font.sm, line: leading.sm };

/**
 * The corner-radius ladder, largest first: 24 for what floats or leads a page, 20 for a card, 14 for a row, 12 for a
 * control, 8 for a badge, and round. Large and soft throughout, as in the website's picture of the app.
 */
export const corner = {
  composer: 24,
  /** Round compact control plus its uniform four-point inset. */
  composerCompact: size.send / 2 + 4,
  /** A sheet or an iOS menu: the softest floating surface, as the system's. */
  sheet: 24,
  /** A centered dialog (the settings editors). */
  dialog: 24,
  /** A settings card: a group of rows on one surface. */
  group: 20,
  /** A menu's popup. */
  popup: 14,
  /** Controls stay tight: a field (an input, a number input, a search field), then a button, then an icon button. */
  field: 12,
  control: 12,
  /** A list row. */
  item: 14,
  icon: 12,
  badge: 8,
  key: 8,
  /** A dot, a round button, a capsule. */
  round: 999,
} as const;

/** Spacing steps (points). */
export const space = { xs: 4, sm: 6, md: 8, lg: 12, xl: 16, xxl: 24 } as const;


/**
 * The quiet fills of controls, as the text color's opacity over whatever surface they sit on: the same steps in light
 * and dark. `rest` is a secondary control's own fill, `hover` and `press` its states; a ghost control starts clear and
 * takes `hover` / `press`, and the selected or checked one keeps `selected`.
 */
export const fill = { rest: 0.07, hover: 0.12, press: 0.16, ghostHover: 0.1, ghostPress: 0.15, selected: 0.12, menuOpen: 0.06 } as const;

/**
 * What is picked in a list (a row, a card, a page of the rail): one wash of the text color everywhere, as strong on the
 * page as on a card. Solid black is for the one button that matters, what waits for the owner and the owner's own messages.
 */
export const pickedFill = (): string => alpha(colors.text, isDark() ? 0.1 : 0.07);

/** A control's edge: a neutral hairline of the text color, so it reads as part of the surface rather than a grey line. */
export const edge = { rest: 0.11, hover: 0.18 } as const;

/**
 * How long things take (milliseconds), one of three everywhere: `quick` for a color and for what goes, `settle` for what
 * comes and for a press, `move` for what moves or opens.
 */
export const duration = { quick: 120, settle: 180, move: 240 } as const;

/** The two curves: what comes or moves starts fast and lands slowly (`in`), what goes starts slowly (`out`). */
export const curve: Record<"in" | "out", [number, number, number, number]> = { in: [0.33, 1, 0.68, 1], out: [0.4, 0, 1, 1] };
const css = (way: keyof typeof curve) => `cubic-bezier(${curve[way].join(", ")})` as const;
/** The same for a style's `transitionTimingFunction`. */
export const easing = { in: css("in"), out: css("out") };

/** The same as classes, for the parts that are styled by class: `transition-colors ${motionClass.quick}`. */
export const motionClass = {
  quick: `duration-[${duration.quick}ms] ease-[cubic-bezier(${curve.in.join(",")})] motion-reduce:transition-none`,
  settle: `duration-[${duration.settle}ms] ease-[cubic-bezier(${curve.in.join(",")})] motion-reduce:transition-none`,
  /** Over one of the others, as it goes. */
  leave: `duration-[${duration.quick}ms] ease-[cubic-bezier(${curve.out.join(",")})]`,
};

/**
 * A style's transition. With the system's reduced motion only colors still change over time. NSH sees to that by itself on
 * Android, macOS, Windows and Linux, but on iOS and in a browser a style's transition runs whatever the system says.
 */
export const eases = (properties: string, ms: number = duration.quick, way: keyof typeof curve = "in"): ViewStyle => {
  const moving = reduceMotion() ? properties.split(", ").filter((p) => p.endsWith("color")).join(", ") : properties;
  return moving ? { transitionProperty: moving, transitionDuration: ms, transitionTimingFunction: easing[way] } : { transitionProperty: "none" };
};

/** Runs `value` to `to`; with reduced motion it is there at once, which an `AnimatedValue` does not see to on any platform. */
export const glide = (value: AnimatedValue, to: number, ms: number = duration.settle, way: keyof typeof curve = "in") => {
  if (untracked(reduceMotion)) value.set(to);
  else void value.timing(to, { duration: ms, easing: curve[way] });
};

/** What the next change moves goes to its new place, and what it adds fades in. NSH leaves it out with reduced motion. */
export const relayout = (ms: number = duration.move) => {
  if (untracked(reduceMotion)) return;
  const phase = { type: "bezier", bezier: curve.in } as const;
  LayoutAnimation.configureNext({ duration: ms, create: { ...phase, property: "opacity" }, update: phase, delete: { ...phase, bezier: curve.out, duration: duration.quick, property: "opacity" } });
};

/** Press feedback, kept small: a control gives a little under the finger and settles back (`duration.settle`). Cards, choices and rows barely move. */
export const press = { control: 0.96, row: 0.985 } as const;

/** What is pressed, as its `activeStyle`; its style `eases("transform", duration.settle)`. With reduced motion it dims instead. */
export const sink = (scale: number = press.row): ViewStyle => (reduceMotion() ? { opacity: 0.8 } : { transform: [{ scale }] });

/**
 * A floating surface, for the composer: Apple's Liquid Glass where it is drawn (iOS 26, macOS 26), a
 * blur elsewhere (Windows included). Linux and Android before 12 draw no backdrop, so they stay opaque there, or what is
 * behind would show through the text on it.
 */
export const glass = (tint: string, cornerRadius: number): ViewStyle => ({
  borderRadius: cornerRadius,
  borderCurve: "continuous",
  borderWidth: 1,
  borderColor: alpha(colors.text, 0.1),
  boxShadow: "0 8px 28px rgba(0,0,0,0.1)",
  ...(platform.os === "linux" || (platform.os === "android" && Number(platform.version) < 31)
    ? { backgroundColor: tint }
    : { backgroundColor: alpha(tint, 0.55), glassEffect: "regular" as const, backdropFilter: "blur(20px)" }),
});

/** iOS 26 and later draw Liquid Glass; earlier iOS falls back to a blur. */
export const iosGlass = platform.os === "ios" && Number.parseFloat(platform.version) >= 26;

/**
 * The surface of a menu or sheet on iOS. On iOS 26 it is the bare native glass: no fill over the material, which would
 * hide it, and no hairline or shadow, since the material draws its own edge. Earlier iOS has no glass, so the blur
 * there carries a nearly opaque `tint` with a hairline, which keeps the rows readable over whatever is behind.
 */
export const menuGlass = (tint: string, cornerRadius: number): ViewStyle => ({
  borderRadius: cornerRadius,
  borderCurve: "continuous",
  ...(iosGlass
    ? { borderWidth: 0, backgroundColor: "transparent", boxShadow: "none", glassEffect: "regular" as const, backdropFilter: "blur(20px)" }
    : { borderWidth: 1, borderColor: alpha(colors.text, 0.1), backgroundColor: alpha(tint, 0.9), backdropFilter: "blur(20px)",
        boxShadow: "0 10px 32px rgba(0,0,0,0.16)" }),
});

/**
 * The floating surface of a message composer, which the conversation scrolls under (`clearComposerGlass`): tinted glass with
 * a hairline for the capsule's edge, and no fill over it.
 */
export const composerGlass = (active = false): ViewStyle => ({
  ...clearComposerGlass(corner.composer, active),
  ...eases("background-color, border-color"),
});

/**
 * A one-line composer that grows with its text (a pull request's, a task's), at rest the same pill as the channel's
 * compact one: the field beside the send button, four points inside the glass all around.
 */
export const composerRow = (active = false): ViewStyle => ({
  flexDirection: "row",
  alignItems: "flex-end",
  gap: 8,
  paddingLeft: 18,
  paddingRight: 4,
  paddingVertical: 4,
  ...composerGlass(active),
  borderRadius: corner.composerCompact,
});

/** The field in a `composerRow`: one line is as high as the send button, so its text is level with the arrow. */
export const composerField = (): TextStyle => ({
  flex: 1,
  minWidth: 0,
  minHeight: size.send,
  paddingHorizontal: 0,
  // Windows: its font's ink sits low in the line, as in the channel's composer
  ...(platform.os === "windows" ? { paddingTop: 5.5, paddingBottom: 8.5 } : { paddingVertical: touch ? 10 : 7 }),
  fontSize: touch ? size.text : 15,
  lineHeight: touch ? 24 : 22,
  color: colors.text,
  borderWidth: 0,
  backgroundColor: "transparent",
});
