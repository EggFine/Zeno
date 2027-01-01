/**
 * Unified Nex-style Settings primitives (Section, Card, Row, NavPill, Gradient Tile, Choices).
 *
 * The type is `tokens.ts`'s: section headers, row labels and control values take `controlFont`, descriptions `textSize.small`.
 */
import type { JSX, TextStyle, ViewStyle } from "nsh";
import { platform, signal, Text, View } from "nsh";
import { L } from "../state/i18n";
import { Radio, RadioGroup } from "nsh/base";
import { Icon, type IconName } from "./icons";
import { alpha, colors, isDark } from "./theme";
import { corner, duration, touch, textSize, controlFont } from "./tokens";

/** A row's side inset: on a touch screen the one of the phone's `SetRow`, so both kinds of row line up on a page. */
const rowInset = touch ? 16 : 12;
/** A row's label, the same size in every kind of settings row. */
const rowFont = controlFont;

/** Subtle inset hairline between rows inside a settings card. */
export const cardEdge = () => alpha(colors.text, isDark() ? 0.08 : 0.07);

/** The card's surface fill: clean borderless Nex / macOS System Settings elevation. */
export const cardFill = () => (isDark() ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.032)");

/** What a group of settings is about, in a line or two. What stands after an empty line in `text` is folded until asked for. */
export function SettingsHint(props: { text: string; style: TextStyle & { paddingHorizontal: number } }) {
  const open = signal(false);
  const parts = () => (props.text ?? "").split("\n\n");
  const look = () => { const { paddingHorizontal: _, ...text } = props.style; return text; };
  return (
    <View style={{ gap: 4, paddingHorizontal: props.style.paddingHorizontal }}>
      <Text style={look()}>{parts()[0]}</Text>
      <If when={parts().length > 1}>
        <If when={open()}><Text style={look()}>{parts().slice(1).join("\n\n")}</Text></If>
        <View role="button" testID="hint-more" aria-expanded={open()} accessibilityLabel={open() ? L("Show less", "收起") : L("Learn more", "了解更多")} onPress={() => open.update((o) => !o)} style={{ alignSelf: "flex-start", cursor: "pointer" }} hoverStyle={{ opacity: 0.75 }} hitSlop={8}>
          <Text style={{ ...look(), color: colors.text, fontWeight: "500" }}>{open() ? L("Show less", "收起") : L("Learn more", "了解更多")}</Text>
        </View>
      </If>
    </View>
  );
}

/**
 * A titled group of settings items on one inset-grouped card, matching Nex's `Section` + `Card`.
 */
export function SettingsGroup(props: { /** Left out where the page's own title says it. */ title?: string; subtitle?: string; hint?: string; aside?: JSX.Element; testID?: string; children: JSX.Element }) {
  const title = () => (
    <View style={{ paddingHorizontal: rowInset, gap: 2 }}>
      <Text role="header" style={{ fontSize: textSize.note, fontWeight: "600", color: colors.text }}>
        {props.title}
      </Text>
      <If when={props.subtitle}>
        <Text style={{ fontSize: textSize.small, color: colors.muted }}>{props.subtitle}</Text>
      </If>
    </View>
  );
  return (
    <View testID={props.testID} style={{ gap: 7 }}>
      {props.aside ? (
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
          <View style={{ flex: 1 }}>{title()}</View>
          {props.aside}
        </View>
      ) : props.title ? title() : null}
      <View
        style={{
          borderRadius: corner.group,
          borderCurve: "continuous",
          backgroundColor: colors.surface,
          overflow: "hidden",
        }}
      >
        {props.children}
      </View>
{props.hint ? <SettingsHint text={props.hint} style={{ paddingHorizontal: rowInset, fontSize: textSize.small, lineHeight: touch ? 18 : 17, color: colors.muted }} /> : null}
    </View>
  );
}

/**
 * Standard Nex Settings row: optional leading icon/avatar, 13pt label + optional 11.5pt description on the left,
 * right-aligned control on the right, inset 0.5pt top hairline for every row after the first.
 */
export function SettingsRow(props: {
  label: string;
  description?: string;
  control?: JSX.Element;
  leading?: JSX.Element;
  first?: boolean;
  /** The control under the label rather than beside it, for one too wide to leave the label room. */
  stacked?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  testID?: string;
  style?: ViewStyle;
}) {
  return (
    <View
      testID={props.testID}
      role={props.onPress ? "button" : undefined}
      onPress={props.disabled ? undefined : props.onPress}
      hoverStyle={props.onPress && !props.disabled ? { backgroundColor: colors.glassHover } : undefined}
      activeStyle={props.onPress && !props.disabled ? { backgroundColor: colors.glassPressed } : undefined}
      style={{
        minHeight: touch ? (props.description ? 54 : 46) : props.description ? 46 : 39,
        flexDirection: props.stacked ? "column" : "row",
        alignItems: props.stacked ? "stretch" : "center",
        gap: props.stacked ? 8 : 12,
        paddingHorizontal: rowInset,
        paddingVertical: touch ? 10 : 8,
        opacity: props.disabled ? 0.45 : 1,
        cursor: "default",
        transitionProperty: "background-color",
        transitionDuration: duration.quick,
        ...props.style,
      }}
    >
      <If when={!props.first}>
        <View style={{ position: "absolute", top: 0, left: rowInset, right: rowInset, height: 0.5, backgroundColor: cardEdge() }} />
      </If>
      <If when={props.leading}>{props.leading}</If>
      <View style={{ flex: props.stacked ? undefined : 1, minWidth: 0, gap: 2 }}>
        <Text style={{ fontSize: rowFont, fontWeight: "400", color: colors.text, numberOfLines: 2 }}>{props.label}</Text>
        <If when={props.description}>
          <Text style={{ fontSize: textSize.small, lineHeight: touch ? 17 : 15.5, color: colors.muted, numberOfLines: 3 }}>{props.description}</Text>
        </If>
      </View>
      <If when={props.control}>{props.control}</If>
    </View>
  );
}

/** A section's icon on a quiet square. */
export function SettingsTile(props: { icon: IconName; size?: number }) {
  const s = () => props.size ?? 20;
  return (
    <View style={{ width: s(), height: s(), borderRadius: Math.round(s() * 0.3), borderCurve: "continuous", backgroundColor: colors.raised, alignItems: "center", justifyContent: "center" }}>
      <Icon name={props.icon} size={Math.round(s() * 0.6)} tint={colors.text} weight={1.9} />
    </View>
  );
}

/** One item of a `SettingsGroup`: inset hairline above all but `first`, compact Nex row height, translucent hover. */
export function SettingsItem(props: { first?: boolean; /** What a press does, for a screen reader, where the words in it do not say it. */ label?: string; testID?: string; style?: ViewStyle; onPress?: () => void; children: JSX.Element }) {
  return (
    <View
      testID={props.testID}
      onPress={props.onPress}
      role={props.onPress ? "button" : undefined}
      accessibilityLabel={props.label}
      hoverStyle={props.onPress ? { backgroundColor: colors.glassHover } : undefined}
      activeStyle={props.onPress ? { backgroundColor: colors.glassPressed } : undefined}
      style={{
        minHeight: touch ? 46 : 39,
        gap: 10,
        paddingHorizontal: rowInset,
        paddingVertical: touch ? 10 : 8,
        cursor: "default",
        transitionProperty: "background-color",
        transitionDuration: duration.quick,
        ...props.style,
      }}
    >
      <If when={!props.first}>
        <View style={{ position: "absolute", top: 0, left: rowInset, right: rowInset, height: 0.5, backgroundColor: cardEdge() }} />
      </If>
      {props.children}
    </View>
  );
}

/** One choice of a `SettingsChoices` group. */
export type SettingsChoice = { id: string; label: string; detail?: string; testID?: string };

/**
 * A group of exclusive choices as rows of a `SettingsGroup`: inset hairlines, quiet glass hover, crisp check.
 */
export function SettingsChoices(props: { label: string; choices: SettingsChoice[]; selected: string | null; onPick: (id: string) => void }) {
  return (
    <RadioGroup>
      <Each of={props.choices} key={(c) => c.id}>
        {(c, i) => (
          <Radio
            testID={c().testID}
            checked={c().id === props.selected}
            onChange={() => props.onPick(c().id)}
            accessibilityLabel={c().label}
            hoverStyle={{ backgroundColor: colors.glassHover }}
            activeStyle={{ backgroundColor: colors.glassPressed }}
            style={{
              minHeight: touch ? 44 : 38,
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              paddingHorizontal: rowInset,
              paddingVertical: 8,
              cursor: "default",
              transitionProperty: "background-color",
              transitionDuration: duration.quick,
            }}
          >
            <If when={i() > 0}>
              <View style={{ position: "absolute", top: 0, left: rowInset, right: rowInset, height: 0.5, backgroundColor: cardEdge() }} />
            </If>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: rowFont, color: colors.text }}>{c().label}</Text>
              <If when={c().detail}>
                <Text style={{ fontSize: textSize.small, color: colors.muted }}>{c().detail}</Text>
              </If>
            </View>
            <View style={{ width: 20, alignItems: "center" }}>
              <If when={c().id === props.selected}>
                <View testID={`choice-check-${c().testID}`}><Icon name="check" size={14} tint={colors.info} /></View>
              </If>
            </View>
          </Radio>
        )}
      </Each>
    </RadioGroup>
  );
}

/** Ensure unused platform import warning never occurs when tree-shaken. */
export const _settingsPlatform = platform.os;
