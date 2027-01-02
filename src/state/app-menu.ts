// The application menu: macOS's menu bar (on Windows it is each window's bar, hidden here with the title bar; on Linux
// only its shortcuts work). It follows NSH's standard layout: the app menu, Edit, View, Go, Window and Help, with the
// platform's roles for the system's own items. Zeno picks its language itself (./i18n), so the roles carry its labels.
import { effect } from "nsh";
import { isAvailable as hasWindow, Menu, type MenuItem } from "nsh/desktop";
import { L } from "./i18n";

/** What the signed-in chat adds to the menu: its state and the commands its keys already run. */
export type MenuChat = {
  /** The conversation is on screen. */
  conversation: boolean;
  /** Decisions are waiting: the decision items can act. */
  pending: number;
  settings: () => void;
  toggleConversation: () => void;
  channel: () => void;
  tasks: () => void;
  memory: () => void;
  next: () => void;
  previous: () => void;
  reply: () => void;
  bottom: () => void;
  compose: () => void;
  shortcuts: () => void;
};

export type Appearance = "system" | "light" | "dark";

/** What the app itself offers, signed in or not. */
export type MenuApp = {
  appearance: Appearance;
  setAppearance: (pref: Appearance) => void;
  toggleAppearance: () => void;
  lang: "en" | "zh";
  setLang: (id: "en" | "zh") => void;
  checkForUpdates: () => void;
  open: (url: string) => void;
};

export const HOMEPAGE = "https://zeno.eggfine.com/";
export const ISSUES = "https://github.com/EggFine/Zeno/issues";

/** The application menu for `chat` (null while signed out). Shortcuts the chat page binds with `keymap` are listed with
 * the same keystroke and `when`, so the menu shows them and the page's binding, which comes first, keeps running them. */
export function appMenu(chat: MenuChat | null, app: MenuApp): MenuItem[] {
  const off = !chat;
  const noDecision = !chat || chat.pending === 0;
  const sep = { type: "separator" } as const;
  const items: (MenuItem | false)[] = [
    {
      label: "Zeno",
      submenu: [
        { role: "about", label: L("About Zeno", "关于 Zeno") },
        sep,
        { label: L("Settings…", "设置…"), shortcut: "mod+,", disabled: off, onSelect: () => chat?.settings() },
        { label: L("Check for Updates…", "检查更新…"), onSelect: app.checkForUpdates },
        sep,
        { role: "hide", label: L("Hide Zeno", "隐藏 Zeno") },
        { role: "hideOthers", label: L("Hide Others", "隐藏其他") },
        { role: "showAll", label: L("Show All", "全部显示") },
        sep,
        { role: "quit", label: L("Quit Zeno", "退出 Zeno") },
      ],
    },
    {
      label: L("Edit", "编辑"),
      submenu: [
        { role: "undo", label: L("Undo", "撤销") },
        { role: "redo", label: L("Redo", "重做") },
        sep,
        { role: "cut", label: L("Cut", "剪切") },
        { role: "copy", label: L("Copy", "拷贝") },
        { role: "paste", label: L("Paste", "粘贴") },
        { role: "selectAll", label: L("Select All", "全选") },
      ],
    },
    {
      label: L("View", "显示"),
      submenu: [
        {
          label: chat?.conversation === false ? L("Show Conversation", "显示会话") : L("Hide Conversation", "隐藏会话"),
          shortcut: "mod+b", disabled: off, onSelect: () => chat?.toggleConversation(),
        },
        sep,
        {
          label: L("Appearance", "外观"),
          submenu: [
            ...(["system", "light", "dark"] as const).map((pref) => ({
              label: pref === "system" ? L("System", "跟随系统") : pref === "light" ? L("Light", "浅色") : L("Dark", "深色"),
              checked: app.appearance === pref,
              onSelect: () => app.setAppearance(pref),
            })),
            sep,
            { label: L("Switch Light / Dark", "切换浅色 / 深色"), shortcut: "mod+shift+l", onSelect: app.toggleAppearance },
          ],
        },
        {
          label: L("Language", "语言"),
          submenu: [
            { label: "English", checked: app.lang === "en", onSelect: () => app.setLang("en") },
            { label: "简体中文", checked: app.lang === "zh", onSelect: () => app.setLang("zh") },
          ],
        },
        sep,
        // No label: AppKit titles it Enter / Exit Full Screen as the window's state changes.
        { role: "toggleFullScreen" },
      ],
    },
    {
      label: L("Go", "前往"),
      submenu: [
        { label: L("Channel", "主会话"), disabled: off, onSelect: () => chat?.channel() },
        { label: L("Tasks", "任务"), disabled: off, onSelect: () => chat?.tasks() },
        { label: L("Rules & memory", "规则与记忆"), disabled: off, onSelect: () => chat?.memory() },
        sep,
        { label: L("Next Decision", "下一件等你决定的事"), shortcut: "alt+j", disabled: noDecision, onSelect: () => chat?.next() },
        { label: L("Previous Decision", "上一件等你决定的事"), shortcut: "alt+k", disabled: noDecision, onSelect: () => chat?.previous() },
        { label: L("Reply to Decision", "回复当前这件事"), shortcut: "alt+r", disabled: noDecision, onSelect: () => chat?.reply() },
        sep,
        { label: L("Back to Bottom", "回到底部"), shortcut: "alt+g", disabled: off, onSelect: () => chat?.bottom() },
        { label: L("Focus Message Box", "聚焦输入框"), shortcut: "mod+k", disabled: off, onSelect: () => chat?.compose() },
      ],
    },
    {
      label: L("Window", "窗口"),
      submenu: [
        { role: "minimize", label: L("Minimize", "最小化") },
        { role: "zoom", label: L("Zoom", "缩放") },
        sep,
        { role: "close", label: L("Close", "关闭") },
      ],
    },
    {
      label: L("Help", "帮助"),
      submenu: [
        { label: L("Keyboard Shortcuts", "快捷键一览"), shortcut: "shift+/", when: "notEditing", disabled: off, onSelect: () => chat?.shortcuts() },
        sep,
        { label: L("Zeno Website", "Zeno 官网"), onSelect: () => app.open(HOMEPAGE) },
        { label: L("Report an Issue…", "反馈问题…"), onSelect: () => app.open(ISSUES) },
      ],
    },
  ];
  return items.filter((i): i is MenuItem => !!i);
}

/** Sets the application menu on desktops, following `chat`, the app's state and the language. */
export function setupAppMenu(chat: () => MenuChat | null, app: () => MenuApp) {
  if (!hasWindow) return;
  effect(() => Menu.setApplicationMenu(appMenu(chat(), app())));
}
