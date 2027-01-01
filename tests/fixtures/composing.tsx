import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { SearchField } from "../../src/ui";

/** A search field and how often Return searched in it. */
function App() {
  const query = signal("");
  const searched = signal(0);
  return (
    <View style={{ flex: 1, padding: 20, gap: 12 }}>
      <SearchField testID="search" value={query()} onChange={query.set} onSubmit={() => searched.update((n) => n + 1)} onClear={() => query.set("")} />
      <Text>{`searched ${searched()}`}</Text>
    </View>
  );
}

mount(() => <Window id="main">{App}</Window>);
