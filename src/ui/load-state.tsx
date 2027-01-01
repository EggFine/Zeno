/** What a page shows in place of what it could not read. */
import type { ViewStyle } from "nsh";
import { effect, signal, Text, untracked, View } from "nsh";
import { L } from "../state/i18n";
import { Button } from "./controls";
import { colors } from "./theme";

/** How many times the app has connected to the server, the last one included; set by the app. */
export const connections = signal(0);

/**
 * One sentence and a Retry button. Each time the connection comes back it retries once by itself: one request for a page
 * that shows an error, none for the others. Without `onRetry` there is nothing to ask again for (a file that is gone).
 */
export function LoadError(props: { text: string; onRetry?: () => void; /** The retry is on its way. */ loading?: boolean; /** The button's is this with "-retry". */ testID?: string; style?: ViewStyle }) {
  const id = () => props.testID ?? "load-error";
  let was = untracked(connections);
  effect(() => {
    const n = connections();
    if (n === was) return;
    was = n;
    if (n) untracked(() => props.onRetry?.());
  });
  return (
    <View testID={id()} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 8, ...props.style }}>
      <Text style={{ flexShrink: 1, fontSize: 14, lineHeight: 20, color: colors.danger }}>{props.text}</Text>
      <If when={props.onRetry}>
        <Button size="sm" label={L("Retry", "重试")} loading={props.loading} onPress={() => props.onRetry?.()} testID={`${id()}-retry`} />
      </If>
    </View>
  );
}
