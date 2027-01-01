import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { Button, Input, SearchField } from "../../src/ui";

/** A search field and a plain one with a button that empties it, and how often Return submitted them. */
function App() {
  const query = signal("");
  const searched = signal(0);
  const name = signal("");
  const named = signal(0);
  return (
    <View style={{ flex: 1, padding: 20, gap: 12 }}>
      <SearchField testID="search" value={query()} onChange={query.set} onSubmit={() => searched.update((n) => n + 1)} onClear={() => query.set("")} />
      <Text>{`searched ${searched()}`}</Text>
      <Input testID="name" value={name()} onChange={name.set} onSubmit={() => named.update((n) => n + 1)} />
      <Button testID="name-discard" label="Discard" onPress={() => name.set("")} />
      <Text>{`named ${named()}`}</Text>
    </View>
  );
}

mount(() => <Window id="main">{App}</Window>);
