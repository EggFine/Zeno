// An option of a card, "A: short name — exactly what happens": its letter (a menu: its number), its name, and the rest.
// The app's card and the Worker's notifications read it here. It is for showing only: what an answer means (chosenOptions,
// the gates, the judge) is read from the whole option. No UI, no I/O.

export type Option = { letter: string; name: string; rest: string };

/** What can stand on either side of a range: a figure with its unit, a day, a month, a single letter. */
const FIGURE = "(?:[#$¥￥€£第]|pr\\s?|v)?\\s?(?:\\d[\\d,:]*(?:\\.\\d+)?|[一二三四五六七八九十百千两半]+)\\s?(?:%|‰|°|℃|秒|分钟?|小时|天|日|周|星期|个?月|年|点|号|项|条|个|次|人|万?元|美元|[kmgt]b|ms|s|min(?:ute)?s?|h|hours?|days?|weeks?|months?|years?|items?|dollars?|users?)?";
const DAY = "(?:周|星期|礼拜)[一二三四五六日天]|今天|明天|后天|上午|中午|下午|晚上|本周|下周|本月|下月|(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?|(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*";
const ENDS = new RegExp(`(?:^|[^\\d.a-z])(?:${FIGURE}|${DAY}|[a-z])$`, "i"), ALONE = new RegExp(`^(?:${FIGURE}|[a-z])$`, "i"), DAYS = new RegExp(`^(?:${DAY})(?![a-z])`, "i");
const isRange = (left: string, right: string) => (ENDS.test(left) && (ALONE.test(right) || DAYS.test(right))) || (/[$¥￥€£]\s?[\d.,]+$/.test(left) && /^[$¥￥€£]\s?\d/.test(right));
/** Inside a link, a piece of code, or an open bracket or quote a dash is no separator. */
const SKIP = /https?:\/\/\S+|www\.\S+|`[^`]*`/gi, OPEN = /[（(「『“《[][^）)」』”》\]]*$/;
const SPACED = /\s+(?:—+|–|-)\s+/;

/** Where the name ends and the rest begins: the first dash with a space on both sides, else the first "——". Never a range ("3 - 5 days",
 *  "周一 — 周五"), a shell's "--" or one glued to a word. Where it is not clear there is none, and the option is shown whole. */
function dashOf(text: string): { at: number; end: number } | null {
  const plain = text.slice(0, 120).replace(SKIP, (m) => "x".repeat(m.length)); // a name is shorter than that
  for (const dash of [new RegExp(SPACED, "g"), /——+/g]) for (const m of plain.matchAll(dash)) {
    const at = m.index!, end = at + m[0].length, left = plain.slice(0, at).trimEnd(), right = plain.slice(end).trimStart();
    if (left && right && !OPEN.test(left) && !isRange(left, right.split(SPACED)[0]!)) return { at, end };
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

/** What cannot be taken back, goes public or costs money. A word too many here only costs a card its buttons. */
const ACTS: RegExp[] = [
  /合并|合进|合入|\b(?:merg(?:e[sd]?|ing)|squash\w*)\b/gi,
  /发布|发行|上线|部署|上架|下架|上传|公开|开源|打标签|发[^，。；、,;\s]{0,5}版|发\s?v?\d|\b(?:releas(?:e[sd]?|ing)|publish\w*|deploy\w*|ship(?:s|ped|ping)?|upload\w*|public|open[- ]sourc\w+|tag(?:s|ged|ging)?|submit\w*)\b/gi,
  /删|清空|清除|清理|移除|抹掉|卸载|销毁|\b(?:delet\w+|remov\w+|eras\w+|wip(?:e[sd]?|ing)|drop(?:s|ped|ping)?|purg\w+|prun\w+|uninstall\w*|destroy\w*)\b/gi,
  /关(?:闭|掉|停|了)|关\s?(?:PR|#|这|那|两|全)|\bclos(?:e[sd]?|ing)\b/gi,
  /强推|推送|推到|\b(?:force|push(?:e[sd]|ing)?)\b/gi,
  /取消|撤销|覆盖|重置|回滚|回退|停用|降级|改写|重写|\b(?:cancel\w*|revok\w+|overwrit\w+|reset\w*|rewrit\w+|roll(?:s|ed|ing)?[ -]?back|downgrad\w+)\b/gi,
  /付费|付款|支付|付[^，。；,;\s]{0,4}(?:元|钱)|购买|买|花钱|扣费|收费|充值|订阅|续费|[\d一二三四五六七八九十百千万两]\s?(?:元|块钱)|美元|美金|欧元|人民币|[$¥￥€£]\s?\d|\b(?:pay\w*|paid|buy\w*|bought|purchas\w+|subscri\w+|charg\w+|costs?|fees?|dollars?|euros?|yuan|usd|cny)\b/gi,
];
/** To write to somebody. The words that go out are on the card only, so this is never answered from a notification. */
const SENDS = [/发(?:送|出|给|到|帖|信|邮件|消息|评论)|代发|由\s*Zeno\s*发|回复|回信|答复|评论|留言|\b(?:sen(?:ds?|t|ding)|post(?:s|ed|ing)?|repl(?:y|ies|ied|ying)|e-?mails?|comments?|tweets?)\b/gi];
/** "不发版", "没有删除", "no release", "without merging": not done. Only a few words may stand between, so "不改代码就发布" is done; so is "分别合并". */
const NOT = /(?:(?<!不[能得可会])不|没有?|未|无需|无须|(?<![分特个级类区辨])别|勿|免)(?:会|再|要|用|必|能|去|马上|立刻|自动|同时|先|直接|另外|单独|对外)*\s*$|\b(?:no|not|never|without|nothing|cannot|(?:do|does|did|wo|ca|is|are)n['’]?t)\s+(?:(?:be|been|being|get|yet|to|a|an|any|the|new|automatically)\s+)*$/i;
const FINAL = /收不回|不能撤回|无法撤回|不可撤回|撤不回|不能恢复|无法恢复|不可恢复|不可逆|永久|(?:cannot|can['’]?t|not) be (?:taken back|undone|reversed|restored)|irreversibl|permanent|for good/i;
/** A name that is a clear no, not now, later or as it is. */
const NO = /^(?:(?:这次|现在|目前|都|全部|先|暂时?|再|还|继续)*\s*(?:不|别(?![的人处])|暂缓|以后再|之后再|稍后|晚点|下次再|等(?![级于])|保留|留着|保持|维持|跳过|搁置)|以后$|(?:no|not|never|later|keep|skip|wait|leave|hold|do not|don['’]?t)\b)/i;
/** Beside such a name, an act that is only spoken of: "等作者回复后再看", "after the next release", "costs nothing". */
const ABOUT = /(?:等|待|直到|下次|下一个?|下个|上次|上一个?)[^，。；,;后就则再并]*$|\b(?:after|before|until|till|once|address(?:es|ed|ing)?|read(?:s|ing)?|awaits?|for)\s+(?:(?:the|a|an|any|its|your|their|all|next|last|first|new|open|review|author|reviewer)(?:['’]s)?\s+)*$/i;
const PASSED = /^[^，。；,;]{0,8}?(?:之|以)?[后前](?=再|[，,。]|$)|^\s+nothing\b/i;
const does = (acts: RegExp[], text: string, spoken = false) => acts.some((act) => [...text.matchAll(act)].some((m) => {
  const left = text.slice(Math.max(0, m.index! - 60), m.index);
  return !NOT.test(left) && !(spoken && (ABOUT.test(left) || PASSED.test(text.slice(m.index! + m[0].length, m.index! + m[0].length + 20))));
}));

/** Second net: nothing in the rest that cannot be taken back, unless the name says it too or only turns it down. */
const restTold = (name: string, rest: string, no: boolean) =>
  !does(SENDS, rest, no) && ACTS.every((a) => !does([a], rest, no) || does([a], name)) && (!FINAL.test(rest) || does(ACTS, name));
/** Whether a press on the name alone is an informed one: the name itself says an act ("合并并发版") or a clear no ("先不合并"), never
 *  only "同意" or "Go on", and the rest, which the notification does not show, adds nothing of weight. */
export function tellsAll(name: string, rest: string): boolean {
  const act = does(ACTS, name), no = !act && NO.test(name);
  return (act || no) && !does(SENDS, name) && restTold(name, rest, no);
}
/** No card has longer options than this; the patterns above are not run on more. */
const LONGEST = 2000;

/** The buttons of a card's notification, "A: Merge only": every option by its whole name, or by all its words where they are as
 *  short. None at all when one does not fit, does not say what a press does (`tellsAll`), or reads like another: then the notification
 *  only opens the card. `menu`: numbered without a mark ("1 Write tests", "all"), and a pick only starts a task. */
export function optionButtons(options: readonly string[], menu = false): string[] {
  if (options.length > 26 || options.some((o) => o.length > LONGEST)) return [];
  const all = options.map((o) => {
    const every = menu && o.trim().match(/^(all|none)$/i);
    return every ? { letter: every[1]!.toLowerCase(), name: "", rest: "" } : splitOption(menu ? o.replace(/^(\s*\d+)\s+/, "$1. ") : o);
  });
  const names = all.map((o) => unmarked(o.name || o.rest));
  const fit = all.every((o, i) => o.letter && (/^(all|none)$/.test(o.letter) || (names[i] && columns(names[i]!) <= BUTTON && (menu ? restTold : tellsAll)(names[i]!, o.name ? o.rest : "", false))));
  const apart = (texts: string[]) => new Set(texts.map((t) => t.toLowerCase())).size === texts.length;
  return fit && apart(all.map((o) => o.letter)) && apart(names.filter(Boolean)) ? all.map((o, i) => (names[i] ? `${o.letter}: ${names[i]}` : o.letter)) : [];
}
