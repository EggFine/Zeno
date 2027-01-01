import { mount, signal, Text, View } from "nsh";
import { Button, connections, LoadError } from "../../src/ui";

function App() {
  const error = signal("Can’t reach the server"), reads = signal(0);
  return (
    <View style={{ flex: 1, padding: 24, gap: 8 }}>
      <Button testID="up" label="Up" onPress={() => connections.update((n) => n + 1)} />
      <Button testID="clear" label="Clear" onPress={() => error.set("")} />
      <Text testID="reads">{String(reads())}</Text>
      <If when={error()}><LoadError text={error()} onRetry={() => reads.update((n) => n + 1)} /></If>
      <LoadError testID="gone" text="This file no longer exists." />
    </View>
  );
}
mount(App);
