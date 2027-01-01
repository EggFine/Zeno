// An option of a card, "A: short name — exactly what happens": its letter (a menu: its number), its name, and the rest.
// The app's card and the Worker's notifications read it here. It is for showing only: what an answer means (chosenOptions,
// the gates, the judge) is read from the whole option. No UI, no I/O.

export type Option = { letter: string; name: string; rest: string };

/** The dash between a name and the rest. One between two digits without spaces is a range ("第 1—5 项"). */
const DASH = /\s+(?:—+|–|--?)\s+|(?<![\d—])—+|—+(?![\d—])/;
/** Longer than this (20 Chinese characters, 40 letters) it is a sentence, not a name: an option from before names is shown as it was. */
const NAME = 40;
/** What a notification's button has room for (7 Chinese characters, 14 letters), the letter before it not counted. Chrome on
 *  Android puts two answers and a button of its own in one row and ends a longer label in "…": on a phone 360 dp wide, two
 *  buttons of 7 characters at 14 sp with their letter and padding (about 140 dp each) and Chrome's (about 50 dp) fill it. */
export const BUTTON = 14;

/** The room a text takes: a Chinese character that of two letters. */
export const columns = (text: string) => [...text].reduce((n, c) => n + (c > "\u2e7f" ? 2 : 1), 0);

/** The name and the rest of an option's words, its letter taken off already. Without a name all of it is the rest. */
export function nameOf(words: string): { name: string; rest: string } {
  const text = words.trim(), dash = text.match(DASH);
  const name = dash ? text.slice(0, dash.index).trim() : "", rest = dash ? text.slice(dash.index! + dash[0].length).trim() : "";
  return name && rest && columns(name) <= NAME ? { name, rest } : { name: "", rest: text };
}

export function splitOption(option: string): Option {
  const m = option.match(/^\s*([A-Za-z]|\d+)\s*[:：.、)）]\s*/);
  return { letter: m ? m[1]!.toUpperCase() : "", ...nameOf(option.slice(m?.[0].length ?? 0)) };
}

/** A name without the "(recommended)" some agents write into it, for where that is said beside it or there is no room. */
export const unmarked = (name: string) => name.replace(/\s*[（(]\s*(?:推荐|建议|recommended)\s*[)）]\s*/i, "").trim() || name;

/** The buttons of a card's notification, "A: Merge only": every option by its whole name, or by all its words where they are as
 *  short. None at all when one does not fit or two read the same: then the notification only opens the card. */
export function optionButtons(options: readonly string[]): string[] {
  const all = options.map(splitOption), names = all.map((o) => unmarked(o.name || o.rest));
  const fit = all.every((o, i) => o.letter && names[i] && columns(names[i]!) <= BUTTON) && new Set(names.map((n) => n.toLowerCase())).size === all.length;
  return fit ? all.map((o, i) => `${o.letter}: ${names[i]}`) : [];
}
