/** A row to press in a list: one look for every entry, with its own context menu. */
import type { JSX, ViewStyle } from "nsh";
import { signal, View } from "nsh";
import { ContextMenu } from "nsh/base";
import { MenuPanel, menuBox, menuEnter, seeThroughFill } from "./menu";
import { alpha, colors } from "./theme";
import { corner, duration, fill, press, size } from "./tokens";
import { Tooltip } from "./tooltip";

/**
 * A row, `size.row` high, its fill reaching past the text on both sides; `style` makes a card of it. `menu` is its context menu: while that is open the row keeps a light fill (`fill.menuOpen`, fainter than selected),
 * so it is clear which row the menu is about. `menuOff`: there is nothing to choose from it now.
 */
export function ListRow(props: { onPress?: () => void; title?: string; menu?: JSX.Element; menuOff?: boolean; testID?: string; style?: ViewStyle; children: JSX.Element }) {
  const menuOpen = signal(false);
  const row = (
    <View
      testID={props.testID}
      onPress={props.onPress}
      role={props.onPress ? "button" : undefined}
      accessibilityLabel={props.title}
      tooltip={props.title && !props.onPress ? <Tooltip label={props.title} placement="right" /> : undefined}
      hoverStyle={props.onPress ? { backgroundColor: props.style?.backgroundColor ? colors.hover : colors.glassHover } : undefined}
      activeStyle={props.onPress ? { transform: [{ scale: press.row }] } : undefined}
      style={{
        minHeight: size.row,
        minWidth: 0,
        overflow: "hidden",
        marginHorizontal: props.style ? 0 : -12,
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 12,
        borderRadius: corner.item,
        borderCurve: "continuous",
        cursor: props.onPress ? "pointer" : undefined,
        backgroundColor: "transparent",
        ...props.style,
        ...(menuOpen() ? { backgroundColor: alpha(colors.text, fill.menuOpen * seeThroughFill) } : {}),
        transitionProperty: "background-color, transform",
        transitionDuration: duration.settle,
        transitionTimingFunction: "ease-out",
      }}
    >
      {props.children}
    </View>
  );
  if (!props.menu) return row;
  return (
    <ContextMenu disabled={props.menuOff} margin={8} popupStyle={menuBox()} popupStartingStyle={menuEnter()} onOpenChange={({ open }) => menuOpen.set(open)} trigger={row}>
      <MenuPanel>{props.menu}</MenuPanel>
    </ContextMenu>
  );
}
