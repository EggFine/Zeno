// An option of a card, "A: short name — exactly what happens": its letter (a menu: its number), its name, and the rest.
// The app's card and the Worker's notifications read it here. It is for showing only: what an answer means (chosenOptions,
// the gates, the judge) is read from the whole option. No UI, no I/O.

export type Option = { letter: string; name: string; rest: string };

/** What can stand on either side of a range: an amount or a number with its unit, a day, a month, a single letter. */
const NUM = "[\\d一二三四五六七八九十百千两半]", DAY = "(?:周|星期|礼拜)[一二三四五六日天]|今天|明天|后天|上午|中午|下午|晚上|本周|下周|本月|下月|(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?|(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*|[a-z]";
const ENDS = new RegExp(`(?:${NUM}[\\d.,:]*\\s*(?:[%‰°℃]|[a-z]{1,8}|[\\u4e00-\\u9fff]{1,4})?|(?:^|[^a-z])(?:${DAY}))$`, "i");
const STARTS = new RegExp(`^(?:(?:约|大约|第|[~≈#$¥￥€£]|[a-z]{1,3})?\\s*${NUM}|(?:${DAY})(?![a-z]))`, "i");
/** Inside a link, a piece of code, or an open bracket or quote a dash is no separator. */
const SKIP = /https?:\/\/\S+|www\.\S+|`[^`]*`/gi, OPEN = /[（(「『“《[][^）)」』”》\]]*$/;

/** Where the name ends and the rest begins: the first dash with a space on both sides, else the first "——". Never a range ("3 - 5 days",
 *  "周一 — 周五"), a shell's "--" or one glued to a word. Where it is not clear there is none, and the option is shown whole. */
function dashOf(text: string): { at: number; end: number } | null {
  const plain = text.replace(SKIP, (m) => "x".repeat(m.length));
  for (const dash of [/\s+(?:—+|–|-)\s+/g, /——+/g]) for (const m of plain.matchAll(dash)) {
    const at = m.index!, end = at + m[0].length, left = plain.slice(0, at).trimEnd(), right = plain.slice(end).trimStart();
    if (left && right && !OPEN.test(left) && !(ENDS.test(left) && STARTS.test(right))) return { at, end };
  }
  return null;
}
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
  const text = words.trim(), dash = dashOf(text);
  const name = dash ? text.slice(0, dash.at).trim() : "", rest = dash ? text.slice(dash.end).trim() : "";
  return name && rest && columns(name) <= NAME ? { name, rest } : { name: "", rest: text };
}

export function splitOption(option: string): Option {
  const m = option.match(/^\s*([A-Za-z]|\d+)\s*[:：.、)）]\s*/);
  return { letter: m ? m[1]!.toUpperCase() : "", ...nameOf(option.slice(m?.[0].length ?? 0)) };
}

/** A name without the "(recommended)" some agents write into it, for where that is said beside it or there is no room. */
export const unmarked = (name: string) => name.replace(/\s*[（(]\s*(?:推荐|建议|recommended)\s*[)）]\s*/i, "").trim() || name;

/** What cannot be taken back or costs money. A word too many here only costs a card its buttons. */
const ACTS: RegExp[] = [
  /合并|合进|合入|\b(?:merg(?:e[sd]?|ing)|squash\w*)\b/gi,
  /发布|发行|上线|部署|发[^，。；、,;\s]{0,5}版|发\s?v?\d|\b(?:releas(?:e[sd]?|ing)|publish\w*|deploy\w*|ship(?:s|ped|ping)?)\b/gi,
  /删|清空|清除|清理|移除|抹掉|\b(?:delet\w+|remov\w+|eras\w+|wip(?:e[sd]?|ing)|drop(?:s|ped|ping)?|purg\w+|prun\w+)\b/gi,
  /关(?:闭|掉|停|了)|关\s?(?:PR|#|这|那|两|全)|\bclos(?:e[sd]?|ing)\b/gi,
  /强推|推送|推到|\b(?:force|push(?:e[sd]|ing)?)\b/gi,
  /取消|撤销|覆盖|重置|回滚|停用|\b(?:cancel\w*|revok\w+|overwrit\w+|reset\w*)\b/gi,
  /付费|付款|支付|付[^，。；,;\s]{0,4}(?:元|钱)|购买|买|花钱|扣费|收费|充值|订阅|续费|\d\s?(?:元|美元|美金|刀|块钱)|[$¥￥€£]\s?\d|\b(?:pay\w*|paid|buy\w*|bought|purchas\w+|subscri\w+|charg\w+|costs?|usd|cny)\b/gi,
];
/** To write to somebody. The words that go out are on the card only, so this is never answered from a notification. */
const SENDS = /发(?:送|出|给|到|帖|信|邮件|消息|评论)|代发|由\s*Zeno\s*发|回复|回信|答复|评论|留言|\b(?:sen(?:ds?|t|ding)|post(?:s|ed|ing)?|repl(?:y|ies|ied|ying)|e-?mails?|comments?|tweets?)\b/gi;
/** "不发版", "没有删除", "no release", "without merging": not done. Only a few words may stand between, so "不改代码就发布" is done. */
const NOT = /(?:不|没有?|未|无需|无须|别|勿|免)(?:会|再|要|用|必|能|去|马上|立刻|自动|同时|先|直接|另外|单独|对外)*\s*$|\b(?:no|not|never|without|nothing|cannot|(?:do|does|did|wo|ca|is|are)n['’]?t)\s+(?:(?:be|been|being|get|yet|to|a|an|any|the|new|automatically)\s+)*$/i;
const FINAL = /收不回|不能撤回|无法撤回|不可撤回|撤不回|不能恢复|无法恢复|不可恢复|不可逆|永久|(?:cannot|can['’]?t|not) be (?:taken back|undone|reversed|restored)|irreversibl|permanent|for good/i;
const does = (act: RegExp, text: string) => [...text.matchAll(act)].some((m) => !NOT.test(text.slice(0, m.index)));

/** Whether a press on the name alone says what is at stake: each act of the rest that cannot be taken back is in the name too. */
export function tellsAll(name: string, rest: string): boolean {
  if (does(SENDS, name) || does(SENDS, rest)) return false;
  return ACTS.every((a) => !does(a, rest) || does(a, name)) && (!FINAL.test(rest) || ACTS.some((a) => does(a, name)));
}

/** The buttons of a card's notification, "A: Merge only": every option by its whole name, or by all its words where they are as
 *  short. None at all when one does not fit, leaves out what cannot be taken back (the notification does not show the rest),
 *  or reads like another: then the notification only opens the card. `menu`: numbered without a mark ("1 Write tests", "all"). */
export function optionButtons(options: readonly string[], menu = false): string[] {
  const all = options.map((o) => {
    const every = menu && o.trim().match(/^(all|none)$/i);
    return every ? { letter: every[1]!.toLowerCase(), name: "", rest: "" } : splitOption(menu ? o.replace(/^(\s*\d+)\s+/, "$1. ") : o);
  });
  const names = all.map((o) => unmarked(o.name || o.rest));
  const fit = all.every((o, i) => o.letter && (/^(all|none)$/.test(o.letter) || (names[i] && columns(names[i]!) <= BUTTON && tellsAll(names[i]!, o.name ? o.rest : ""))));
  const apart = (texts: string[]) => new Set(texts.map((t) => t.toLowerCase())).size === texts.length;
  return fit && apart(all.map((o) => o.letter)) && apart(names.filter(Boolean)) ? all.map((o, i) => (names[i] ? `${o.letter}: ${names[i]}` : o.letter)) : [];
}
