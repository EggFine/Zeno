import { effect, type InputRef, untracked } from "nsh";

/**
 * Lets the app write into a field an input method still composes in: emptied on Send, a command picked, dictation, a
 * message taken back. Pressing a button does not end a composition, and until it ends the platform holds back the value
 * the app sets: Android keeps the underlined word in the field, and it would go out again with the next message.
 * `text` is the field's value. Returns what the field's `onChange` tells each value to, so typing ends no composition.
 */
export function endsComposing(text: () => string, field: () => InputRef | undefined): (typed: string) => void {
  let typed = untracked(text);
  effect(() => {
    const now = text();
    if (now === typed) return;
    typed = now;
    untracked(() => field()?.commitComposition());
  });
  return (value) => { typed = value; };
}
