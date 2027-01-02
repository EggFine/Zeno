# Zeno design rules

How Zeno's desktop client looks and why. `src/ui/README.md` covers the component layer (which control to use, the
radius ladder, states); this file covers the window, its materials and transparency, and the details that keep them
legible. When a change here and the code disagree, fix one of them in the same change.

## The layout

- What waits for the owner comes first. The Today page takes one thing at a time (`FocusCard`): the question as a title, its
  choices as rows the width of the card, each its short name with all of what it does under it in a quieter line
  (`src/state/options.ts`), the recommended one filled. "Next one first" goes round; nothing else on the page is as loud. Under it: what the team is at, what is queued and why, what it finished, its computers.
- There is one place to decide. In a conversation an open question is one black line that leads to Today; an answered one
  keeps the question and the choice, and opens to the whole record.
- Left, a narrow column of pages (`Rail`, `size.rail`): an icon over a word, the number that waits on Today. Right, the
  conversation (`talk`), beside every page from `BESIDE` (960 pt) on. While a task or a pull request is open, the column
  holds what is said about it, and its own message box. Settings and reports take the whole width.
- Narrower than that (an upright tablet, a small window), the conversation is one of the pages; on a phone the pages are
  four tabs (Today, Chat, Tasks, Settings), and pull requests and reports are rows on Today. What a page would leave to the
  message box, such as a lost connection, it says itself where that box is not on screen.
- A run's plan is a bar with a part for each step (`StepBar`), with the step it is at in words; its list is on the task's page.
- A page's sections in settings each carry a line that says what is in them. People have names, not pictures.
- The parts of a white page (Today, Tasks, a computer) have one heading, `PartHead`: note size, medium, muted, flush with the
  cards under it. A page whose first line is its name does not say the name in its header too: the header says what kind of page it is.
- Under a day's heading a time has no date. A list that mixes cards and plain rows keeps one distance from text to text.

## Color

- Black, white and greys, in both appearances. A main action is filled with ink (`accentFill`), one to a card.
- State is a shape before it is a color (`Indicator`): a ring waits for the owner, a thin ring is queued, a full dot runs or
  is online, a grey dot is over. Red is for what failed, and for cancelling or deleting, and nothing else: changes a
  reviewer asked for and a merge conflict are work to do, in ink, and so is the line where the new messages start.
- Every color comes from `theme.json`; `tests/glass.test.tsx` holds the few that are mixed in code to their limits.

## The window

- On Windows the window's background is the system's material behind it, set in `nsh.json` (`window.backdrop`) so Windows
  has it when the window is made (a backdrop set later does not make the window see-through there). At startup the app
  picks `popover` (Acrylic). Windows' Mica only tints the window with the wallpaper and never shows what is behind it, so
  it does not give the see-through look.
- macOS and Linux windows are opaque, and macOS drops the material at startup. A window with a material makes the window
  server draw and blur every window under it on each frame: a scroll ran at about 55 frames a second instead of about 118
  on an M3. For the same reason no glass is as large as the window or a pane; keep it to the composer, pills and buttons.
  The base and the pane are plain fills (`macWindowBase`, `macPaneFill` in `src/ui/glass.ts`), picked to match what glass
  over `colors.sidebar` and `colors.background` gave: pick them again when those colors change.
- No opaque fill may sit between the material and the content. On Windows the app root is transparent once signed in,
  and the pages that show the material (`seeThrough`: today and the settings, on Windows) turn off
  `NavPage`'s `contentBackground` on every desktop. Its default fill is the system window's color, not the theme's: on
  macOS a neutral `#1e1e1e` in the dark appearance, lighter than the cards on it.
- Opacity is decided by layers, and layers multiply. The window's tint (`colors.sidebar`) is the one strong layer;
  the pane over it adds a layer of `colors.background`, and is the firmer of the two in the
  light appearance, where cards on it would else disappear. Changing how transparent the window looks means changing the window's tint, not each surface.

  | Layer (Windows) | Fill |
  |---|---|
  | Window tint, under the column of pages, the pane and the conversation | `colors.sidebar` at 0.93 |
  | Pane, over the tint | `colors.background` at 0.5 dark / 0.72 light |
  | Pane rim | `colors.text` at 0.12 dark / 0.08 light: kept firm so the pane's edge stays clear |


## Pages on phones

- Every color of a page comes from `theme.json`. Never write a system grey (`#1c1c1e`, `#f2f2f2`) next to theme colors: the
  palette has its own hue, and the two show as patches.
- Depth goes one way: a card is a quiet panel set into its page (`colors.surface`: light grey on white, a darker grey in the
  dark appearance). On a phone's settings the light appearance turns it round, white cards on a grey page.
- A page and its system header take one color (`pageColor`, passed as `headerStyle`), so no seam shows under the title.
  Android's own header is a Material grey that is off the palette.
- Settings pages use `groupedPage` / `groupedCard`. Rows of every kind (`SetRow`, `SettingsRow`, `SettingsChoices`) share
  one side inset (16) and one label size (16).
- A settings tile's icon says what the section is (people, a schedule, a key, a package). Two sections never share one glyph
  unless they are the same kind of thing.
- A phone's browser is a phone: what depends on fingers reads `touch` (`tokens.ts`), not `platform.os`, which is `web`
  there. Its sheets are nearly opaque, as Android's: the dimmed page behind turns a light glass sheet grey.
- The header of a page opened from another has the arrow and the page's own title. Only iOS and a desktop's window write where the
  arrow goes beside it; everywhere a screen reader hears it.
- A finger gets 44 pt (`size.control`). A control drawn smaller reaches past its edge with `hitSlop` (`Button` and `IconButton` do
  it themselves, up and down only, as they can stand close together), and the reach of one never covers the next.
- The number on a tab stays clear of the line over the bar, with a ring in the page's color around it.

## Transparency is always frosted

- Floating pills and notices over the timeline (`↓ N 条新消息`, `回到底部`, `已发送`) use **X-grade clear Liquid Glass** (`clearGlassPill` in `src/ui/glass.ts`): on iOS 26+ and macOS 26+, `glassEffect: "clear interactive"` with `backgroundColor: "transparent"`, `borderWidth: 0`, `boxShadow: "none"`, `borderCurve: "circular"`, and a calibrated `glassTintColor` — never an opaque fill over `"regular"`, which turns glass milky grey. On macOS the neutral pills use `"regular"`: with Reduce Transparency on, macOS draws `"clear"` as an opaque dark grey that text cannot be read on.
- The composer and the `↓ N 条新消息` / `回到底部` pill are **always glass** wherever the system draws it. Nothing is filled over the material: a wash of the theme's color, however useful for contrast, turns glass into a flat slab. Contrast comes from `"regular"`, which blurs the text behind, and from `glassTintColor`; the unread pill's ink is a tint too. The composer adds a hairline, without which it has no edge on a white page. `tests/glass.test.tsx` fails when a fill comes back, a tint gets close to solid, or the chat page paints over either surface.
- The composer's send button is black glass (`sendGlass`; white in the dark appearance): the color is the tint, pure black (white) at 0.88, with no fill; at 0.8 the white composer behind turns it gray. It is the one glass control that lies on glass, as the composer's main action. Without Liquid Glass it is the solid circle.
- Merge in a message's pull request row is `liquidGlassButton("success")`: a light tint of ink with an ink label, never a solid block. A row in a message is quiet, and a solid block of color shouts over it. The same test holds it. On the pull request's page, in the confirm dialog and in the iPhone sheet it is the page's one main action, filled as every other (`primary`).
- On earlier macOS/iOS, Web and Android 12+, floating surfaces fall back to `backdropFilter: "blur(24px) saturate(1.6)"` with a crisp specular rim. Only Linux and Android before 12 draw none, and there these surfaces stay opaque.
- Desktop floating panes (`paneGlass`) use directional top/bottom specular light catch (`paneGlassEdge`). The selected segment uses `selectedGlass()` (`regular interactive` on macOS 26+, specular-lit layered pill elsewhere).
- A popup's layer (menus, the account menu) does not see the window under it on Windows, so a blur there has nothing
  to blur. Popups stay all but opaque (0.96) on Windows; the blur is kept for when the runtime draws it.
- Surfaces that lie directly on the system material (the window tint, the chat pane) need no blur of their own: the
  material is already blurred.
- A card on the pane is the theme's `card` color, opaque. What lies on the window's base, as the conversation's column does, is
  already near that color, so a card there is a wash of the text color (`cardFill`).

## Edges and fades

- A scroll's edge that no hairline separates from what is beside it fades out (`maskImage`) instead of cutting its
  content off: `fadeTop` / `fadeBottom` in `App.tsx`, always `EDGE_FADE` (12 pt). One short length everywhere: a long
  fade is a blurred band, and a screen should have few of them.
- Content clears its own fade: pad the scroll's content by the fade's length, so the first and last rows read in full
  at rest.
- A fade runs straight into the element after it, with no gap.
- An edge with a hairline (a page header's bottom border, a dialog header with a border) needs no fade.
- Text that is cut short ("Show more") fades into the surface it lies on; it is never cut through a line, and no hairline
  parts it from its button. The button is there only when enough is hidden to be worth a press (`DESC_SLACK`).
- What scrolls under a floating composer fades into the page before the window's edge, or cut lines of text show below the
  capsule. On an opaque page a gradient of the page's color does it (`pr-composer-scrim`), with no mask on the scroll.
- A view takes one mask. A scroll that fades at both ends takes the top fade on a view around it and the bottom fade
  on itself.

## Highlights on see-through surfaces

- Hover, press and selected fills are the text color at the `fill` steps (`tokens.ts`). On Windows' see-through
  surfaces they are scaled by `seeThroughFill` (0.6), so a selected row does not read as a grey slab over the material.
- A trigger stays highlighted while its menu is open (a list's rows, the account), so it reads as the one the
  menu belongs to.

## Controls

- One size for every control at `md` on the desktops: 36 pt high (`size.control`; a field 38, `size.field`) with 14 pt text
  (`controlFont`). A field, a number input, a search field, a button, a dropdown and a filter button line up in a row
  and read as one set. Phones keep fields at 16 pt, under which iOS zooms a focused field.
- Corners are generous and nest (`corner` in `tokens.ts`): field and button 12, icon button 11, badge 8, key 6; a list row 14,
  a menu popup 16, a settings card 20, a dialog and the composer 24. A control inside a card is always the tighter of the two.
- Controls are flat: no drop shadow under a button, a dropdown or a field (on a see-through surface a drop reads as a
  smudge). Shadows belong to surfaces that float: menus, popovers, dialogs.
- A trigger that opens a choice (`Dropdown`) looks like a secondary `Button`: the field's fill, a 1 pt edge at
  `edge.rest`, a firmer edge under the pointer.
  Among the fields of a form (`field`) it is as high as they are, starts where they start and ends in a plain chevron; at the
  end of a settings row it is the bare value with a round chevron.
- The fields of a form line up: the text of a field of several lines starts where a one-line field's does (`longFieldLook`),
  and a form for something new opens in its first field.
- What is picked looks one way. Among a few side by side (a filter, the sections of a page, a short setting) it is the white
  thumb of `Segmented`, which moves to the next one. In a list (a row, a card, a page of the rail, a command) it is one
  wash of the text color, `pickedFill`. In a menu it is a check at the end. Solid black is never "picked": it is the one
  button that matters, what waits for the owner, and the owner's own messages (a checkbox and a switch are marks, not fills).
- Picking moves nothing: a label keeps its width as it turns bold, and a title over two lines keeps its weight.
- A picked option (`Button` `checked`) takes a wash of the text color and a check mark: the mark says that it is picked, as a wash
  alone reads as pressed.
- A text field's focus strengthens its edge (`fieldFocus`) and draws no ring. Buttons, switches and chips keep the
  keyboard focus ring (`focusRing`): they have no caret to show where the focus is.
- `focusRing` goes on `focusVisibleStyle`, never on `focusStyle`: Tab and the keys bring the ring up, while a click or a
  dialog that opens draws none.
- A dialog that is only for reading (a report, the shortcuts) opens with `autoFocus={false}`, so that no toolbar button
  takes the focus and Space presses none; Tab moves into it. Any other dialog focuses its first control, a field if it can.

## Lists in a card

- The hairline between two rows runs from where the rows' text starts to the card's trailing edge (`RowLine`), whatever
  kind of row it is; rows with an icon in front pass where their text starts as `inset`.
- What adds to a list is its last row and looks the same on every page (`AddRow`): a plus, what it adds in the accent
  tone, and no chevron.
- A row's value is short. What does not fit beside the title goes under it.
- A page is called what the row that opens it is called, and no group on it repeats that name.

## Menus

- Every menu row is a `MenuRow` (`src/ui/menu.tsx`), never a hand-made `MenuItem` with its own padding, type or
  check: one height (30 pt, 44 on phones), one inset and gap (8), a 15 pt leading icon or mark (`lead`), 14 pt label,
  12 pt `detail` under it, `right` for a shortcut or a value, and a choice's check on the trailing side (`checked`).
- A group inside a menu takes a `MenuLabel` title and is parted from the next by a `MenuSep`.
- A custom menu that cannot use `MenuRow` (the account menu's segments) takes its measures from `menuRow`.
- On macOS 26+ the menu is glass with no fill, and it draws its own hairline and a faint shadow (`menuPopup`): a popup's
  window has no shadow, so without them the menu lies flat on a white page. `tests/glass.test.tsx` holds it.
- A menu never lays out the choices of a submenu in itself: the row shows the current value and a chevron, and the choices
  open from it (the account menu's language). Appearance is the exception, as it is one short control: segments.
- On iOS the account menu is the system's glass sheet. What lies on it is a wash of the text color (`Section` and
  `Segmented` with `glass`), never an opaque card, so the sheet reads as one piece of glass. A row with nothing to do
  (Mark all as read) and a masked value are left out rather than shown dimmed.

## The mark

- The app icon's flat ring (a Möbius band, its one turn drawn as a white line) without its white tile:
  `assets/logo/mark-dark.png` and `assets/logo/mark-light.png` (with `@2x` / `@3x`). `assets/icon/icon.svg` is the vector
  source: pure white and near-black (`#0f1011`), with no shadow, shading or border.
- Dark appearance: a white ring. Light appearance: a black one. In the tray the white line is about twice as wide as in the
  icon, or it closes up.
- In the line under GitHub comments it is the tray's ring: a white one on dark pages (`assets/icon/signature-dark.svg`), else a black one
  on a white tile (`signature.svg`), which shows on a light page as the ring alone and can still be read where a dark mail reader takes it.
- It heads the column of pages at 28 pt, centred over the icons. On macOS the window's own buttons are above it.

## Composer

- On desktops the field's text is 15 pt (17 pt on phones), a step under the messages, so the field reads as a field.
- Its line is 22 pt in the 36 pt compact pill. On Windows it is padded 5.5 pt above and 8.5 pt below, so the text's ink
  centres on the round buttons (`+`, the microphone); other desktops pad it evenly. When the size or the font changes,
  re-measure the text against the buttons on each platform.

## Discussion

What the owner writes on a task or a PR is answered in that conversation. There is no page, pane or sidebar item for it.

- While an answer is prepared the conversation shows Zeno's name and `ThinkingDots`, never steps, files read or a log: how
  it got there does not help the owner decide. The answer takes their place.
- In the main chat, going on about a message is the quiet chat icon beside Copy, and "Talk it over first" among a card's choices.
  Both open the task itself with the caret in its composer.
- An answer that proposes a step has one button, "Do this". It puts the step into the composer, editable, with a line
  saying that sending starts the work. Nothing starts from a single press.

| Change | Motion | Reduced motion |
|---|---|---|
| Waiting for an answer | Three dots breathe one after the other, 1.4 s a round | Dots rest at half strength |
| The answer arrives (main chat) | Fades in rising 8pt, 180 ms, as any message | At once |
| The answer arrives (task, PR) | None: it takes the dots' place, and the page keeps its end in view | Same |
| "Do this" pressed | The control's own press; the caret moves to the composer | Same |

## Appearance

- Appearance is Auto, Light or Dark everywhere it is offered (the account menu, settings, the app menu). Auto follows
  the system as it switches and stores nothing; the selected segment is the user's choice, not the current scheme.

## Checking a change

- Look at it on the platform it is for, in both appearances, with the window active (Windows draws Mica and Acrylic
  solid in an inactive window) and over a busy wallpaper.
- Sample pixels from a screenshot when something looks off: a neutral grey where a tint should show means an opaque
  layer is still in the way.
