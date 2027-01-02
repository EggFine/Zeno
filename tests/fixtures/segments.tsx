/** The entry `selected.test.tsx` opens: segments with counts in little room, a row that scrolls and changes while nothing is picked, and a groove around pressables of its own. */
import { mount, signal, View } from "nsh";
import { L, lang } from "../../src/state/i18n";
import { Segmented, SegmentGroove } from "../../src/ui";

const ids = ["T-0001", "T-0002", "T-0003", "T-0004", "T-0005", "T-0006", "T-0007", "T-0008"];
const counted = signal("ready"), task = signal(ids[0]!), at = signal(0), busy = signal(true);

mount(() => (
  <View style={{ flex: 1, gap: 20, padding: 12 }}>
    <View testID="busy" role="button" onPress={() => busy.set(!busy())} style={{ width: 40, height: 40 }} />
    <View testID="chinese" role="button" onPress={() => lang.set("zh")} style={{ width: 40, height: 40 }} />
    <Segmented<string> fill value={counted()} onChange={counted.set} options={["ready:Approved", "conflicts:Conflicts", "changes:To fix", "pending:Review"].map((o) => { const [value, label] = o.split(":") as [string, string]; return { value, label, count: 12, testID: `count-${value}` }; })} />
    <Segmented<string> testID="tasks" bleed={0} value={task()} onChange={task.set} options={ids.map((id) => ({ value: id, label: L(id, `任务编号 ${id}`), busy: id === "T-0001" && busy(), testID: id }))} />
    <View style={{ alignItems: "flex-start" }}>
      <SegmentGroove at={at()} of={3} gap={2}>
        <Each of={[0, 1, 2]}>{(n) => <View testID={`groove-${n()}`} role="button" onPress={() => at.set(n())} style={{ width: 26, height: 22 }} />}</Each>
      </SegmentGroove>
    </View>
  </View>
));
