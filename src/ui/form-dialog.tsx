import type { JSX } from "nsh";
import { Scroll, Text, View } from "nsh";
import { Dialog } from "nsh/base";
import { L } from "../state/i18n";
import { dialogLayer } from "../state/layers";
import { Button, CloseButton } from "./controls";
import { FormSheet, type FormSheetAction, usesFormSheet } from "./form-sheet";
import { alpha, colors, isDark } from "./theme";
import { corner, font, leading, textSize } from "./tokens";

/**
 * The one dialog of the app for anything with fields (the settings editors, a PR's title, a merge): one frame for all of them. A floating card with a soft
 * drop instead of a hard edge, the title (and what it edits, `subtitle`) in the header without a rule under it, and
 * the footer's actions: a destructive one (`danger`) on the leading side, as quiet text, Cancel and the main action
 * on the trailing side. On iOS it is the system's sheet (`FormSheet`).
 */
export function FormDialog(props: {
  testID: string;
  open: boolean;
  title: string;
  subtitle?: string;
  /** The subtitle is an identifier (a key's name): monospace. */
  mono?: boolean;
  width?: number;
  onClose: () => void;
  /** Cancel was pressed, where that is not the same as closing (Escape, a press outside). */
  onCancel?: () => void;
  /** On iOS it opens at half height, over what it is about: a question with few fields. */
  half?: boolean;
  /** The main action. Cancel stands before it; on iOS it is the one in the sheet's bar. */
  action: FormSheetAction & { /** The button's words where there is room for more than the sheet's one. */ long?: string; danger?: boolean };
  /** Why it was not saved: after the fields, or in the sheet under its bar, where the keyboard does not cover it. */
  note?: string;
  /** Defaults to `<form>-note`. */
  noteTestID?: string;
  /** What else the form does (delete it, fill it in): the footer's leading side, or under the fields in the sheet. */
  aside?: JSX.Element;
  /** The close and cancel buttons' names; else they follow the form's. */
  closeTestID?: string;
  cancelTestID?: string;
  /** The app holds the keyboard's Escape for this dialog already. */
  held?: boolean;
  /** The body scrolls when it outgrows the window (the MCP server form). */
  scroll?: boolean;
  children: JSX.Element;
}) {
  if (!props.held) dialogLayer(() => props.open, () => props.onClose(), true);
  const cancelID = props.cancelTestID ?? props.testID.replace(/-editor$/, "-cancel");
  const noteID = props.noteTestID ?? props.testID.replace(/-editor$/, "-note");
  if (usesFormSheet) return (
    <FormSheet full={!props.half} testID={props.testID} open={props.open} title={props.title} action={props.action} onClose={props.onClose}
      closeLabel={L("Close", "关闭")} closeTestID={cancelID} note={props.note} noteTestID={noteID}>
      <If when={props.subtitle}>
        <Text testID={`${props.testID}-subtitle`} style={{ fontSize: textSize.note, lineHeight: 20, color: colors.muted, ...(props.mono ? { fontFamily: "monospace" } : {}) }}>{props.subtitle}</Text>
      </If>
      {props.children}
      {props.aside}
    </FormSheet>
  );
  const body = <View style={{ gap: 18, paddingHorizontal: 24, paddingTop: 18, paddingBottom: 4 }}>
    {props.children}
    <If when={props.note}><Text testID={noteID} style={{ fontSize: textSize.note, color: colors.danger }}>{props.note}</Text></If>
  </View>;
  return (
    <Dialog
      testID={props.testID}
      open={props.open}
      animation="fade"
      onOpenChange={({ open }) => !open && props.onClose()}
      backdropClass="bg-scrim"
      style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 16, pointerEvents: "box-none" }}
    >
      <View
        style={{
          width: "100%",
          maxWidth: props.width ?? 460,
          maxHeight: "100%",
          borderRadius: corner.dialog,
          borderCurve: "continuous",
          borderWidth: 0.5,
          borderColor: alpha(colors.text, isDark() ? 0.14 : 0.08),
          backgroundColor: colors.surface,
          boxShadow: isDark() ? "0 24px 56px -12px rgba(0,0,0,0.6), 0 2px 8px rgba(0,0,0,0.3)" : "0 24px 56px -16px rgba(0,0,0,0.22), 0 2px 8px rgba(0,0,0,0.06)",
          overflow: "hidden",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12, paddingLeft: 24, paddingRight: 14, paddingTop: 18 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 4, paddingTop: 2 }}>
            <Text role="header" style={{ fontSize: font.lg, lineHeight: leading.lg, fontWeight: "600", color: colors.text }}>{props.title}</Text>
            <If when={props.subtitle}>
              <Text testID={`${props.testID}-subtitle`} style={{ fontSize: textSize.note, lineHeight: leading.xs + 2, color: colors.muted, numberOfLines: 2, ...(props.mono ? { fontFamily: "monospace" } : {}) }}>{props.subtitle}</Text>
            </If>
          </View>
          <CloseButton testID={props.closeTestID} label={L("Close", "关闭")} shortcut="Esc" onPress={props.onClose} />
        </View>
        <If when={props.scroll} else={body}>
          <Scroll fadingEdgeLength={14} style={{ flexShrink: 1, minHeight: 0 }}>{body}</Scroll>
        </If>
        {/* a narrow screen in English: what else the form does gets a line of its own */}
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8, rowGap: 8, paddingHorizontal: 24, paddingTop: 22, paddingBottom: 20 }}>
          <View style={{ flexShrink: 0 }}>{props.aside}</View>
          <View style={{ flexShrink: 0, flexDirection: "row", alignItems: "center", gap: 8, marginLeft: "auto" }}>
          <Button label={L("Cancel", "取消")} variant="ghost" onPress={() => (props.onCancel ?? props.onClose)()} testID={cancelID} />
          <Button label={props.action.long ?? props.action.label} variant={props.action.danger ? "danger" : "primary"} loading={props.action.loading} disabled={props.action.disabled} onPress={props.action.onPress} testID={props.action.testID} />
          </View>
        </View>
      </View>
    </Dialog>
  );
}
