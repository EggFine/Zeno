/** Quiet grey places for what is on its way: the page keeps its shape, and nothing moves. */
import { cleanup, signal, View } from "nsh";
import { alpha, colors } from "./theme";
import { corner } from "./tokens";

/** A read that is quicker than this shows no places at all. */
const LATE_MS = 200;

const bar = (width: `${number}%`, height = 12) => <View style={{ width, height, borderRadius: height / 2, backgroundColor: alpha(colors.text, 0.07) }} />;

/** `card`: a large card first, as on Today. `rows`: rows of a list under it; `boxed`, each on a surface of its own. */
export function Skeleton(props: { testID?: string; label: string; card?: boolean; rows?: number; boxed?: boolean }) {
  const late = signal(false);
  const t = setTimeout(() => late.set(true), LATE_MS);
  cleanup(() => clearTimeout(t));
  return (
    <View testID={props.testID ?? "skeleton"} accessibilityLabel={props.label} style={{ gap: props.card ? 26 : props.boxed ? 8 : 0, opacity: late() ? 1 : 0 }}>
      <If when={props.card}>
        <View style={{ height: 190, padding: 24, gap: 16, borderRadius: corner.dialog, borderCurve: "continuous", backgroundColor: colors.surface }}>
          {bar("24%")}
          {bar("62%", 20)}
          {bar("88%")}
          {bar("71%")}
        </View>
      </If>
      <View style={{ gap: props.boxed ? 8 : 0 }}>
        <Each of={Array.from({ length: props.rows ?? 0 }, (_, i) => i)}>
          {(i) => (
            <View style={{ height: props.boxed ? 64 : 44, justifyContent: "center", gap: 9, paddingHorizontal: props.boxed ? 18 : 0, borderRadius: corner.item, borderCurve: "continuous", backgroundColor: props.boxed ? colors.surface : "transparent" }}>
              {bar(`${[52, 38, 61, 45][i() % 4]!}%`)}
              <If when={props.boxed}>{bar(`${[30, 44, 26, 36][i() % 4]!}%`, 9)}</If>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}
