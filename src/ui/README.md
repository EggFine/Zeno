# src/ui — Zeno's component layer

`src/ui` is the only place where Zeno's controls get their look. App code (`App.tsx` and the other folders of `src/`) composes
these components and passes data and behavior; it does not restyle them with inline colors, radii or paddings.

The window's materials, transparency, fades and other cross-cutting look rules are in [`docs/DESIGN.md`](../../docs/DESIGN.md).

## Rules

- New UI uses a `ui` component. If none fits, add or extend one here first, then use it.
- No parallel copies: a control defined in `App.tsx` that duplicates one here is a bug.
- Sizes, radii, spacing, type and the glass surface come from `tokens.ts`; colors from `theme.ts` (`theme.json`).
- Radius ladder, largest first: composer (24) > settings card (14) > menu popup (10) > row (8) > field (7) > button (6)
  > icon button (5) > badge (4) > key (3). Controls stay tight; only the surfaces they sit on are soft.
  A small button never gets a pill; only the composer's send and a dialog's close button are round.
- One set of states everywhere: hover and press are the text color's `fill` steps (`tokens.ts`), keyboard focus on a button,
  switch or chip is `focusRing`, a text field's focus only strengthens its edge (`fieldFocus`, no ring), disabled is
  half strength with no hover or press.
- A text field the app itself writes into (emptied on Send, a clear button, dictation) uses `endsComposing`
  (`composing.ts`), or a word the keyboard still composes stays in it on Android.
- API follows gpui-component: an enum `variant` and `size`, positive flags (`loading`, `selected`, `checked`,
  `tooltip`), never negative switches like `hideX` / `noX`.
- Look follows ReUI / shadcn: flat fills, no decorative borders, no left-border accents. Icons are Lucide (`icons.tsx`).
- Black, white and greys. A state is a shape: a ring waits for the owner, a thin ring is queued, a full dot runs or is online, a grey one is done; red is an error (`Indicator`, `statusColor`).

## Components

| Component | Use |
|---|---|
| `Button` | Labelled action. `variant`: primary / secondary / outline / ghost / danger; `size`: sm / md; `icon`, `loading`, `checked`, `kbd`, `note`, `grow`. |
| `IconButton` | Icon-only action. Square `ghost` (toolbars) in `size` sm / md, or round `primary` (send). `label` is its name and tooltip. |
| `CloseButton` | Closes a dialog or the settings, at the end of the header: a filled circle, 28 points (32 on a touch screen). |
| `Input` | One-line text field, as tall as a `md` button. |
| `Switch` | On / off. |
| `Segmented` | One of a few, all in view (a filter, a page's sections, the appearance): a groove with a thumb that moves. `fill` spans the row; `glass` on a glass sheet; `bleed` scrolls sideways where the labels may not fit. `SegmentGroove` is the same around a menu's own radio items. |
| `Badge` | Short tag. `variant`: neutral / accent / info / warn / danger. |
| `Count` | A number that asks to be seen (unread). `variant`: accent / neutral. |
| `Indicator` | Status mark, told apart by its shape. `status`: running / waiting / done / online / queued / idle / error. |
| `LoadError` | In place of what could not be read: one sentence and Retry; retries once by itself when the connection is back. |
| `Kbd` | A key or shortcut. |
| `Separator` | Hairline; `top` lays it on a row's top edge, `vertical` for columns. |
| `RowLine` | The hairline over a row of a settings card, from its text to the card's trailing edge; `inset` when an icon stands in front of the text. |
| `Tooltip` | Hover bubble with an optional shortcut, for an element's `tooltip`; `TooltipContent` is its bubble. |

## Preview

`nsh run src/ui/preview.tsx` opens every component in each variant; use it for review and before / after screenshots.

## License

The theme, icons and helpers were first vendored from NSH (examples/nsh-gallery-ui, https://github.com/longbridge/nsh)
under the Apache License 2.0 — see LICENSE.
