# Atlas canvas layout

The canvas behaves like a page: it is as wide as the viewport, fixed at 100%,
and scrolls vertically only. Every card holds a slot in a row, so cards never
overlap; what doesn't fit the width wraps to a new row.

| File | Role |
|---|---|
| [`card_layout.ts`](card_layout.ts) | The layout area and the pure rules: fit, contain, wrap, insert |
| [`register_card_flow.ts`](register_card_flow.ts) | Keeps cards in their slots; dragging to reorder |
| [`register_card_placement.ts`](register_card_placement.ts) | Where new cards and clones land |
| [`register_viewport_fit.ts`](register_viewport_fit.ts) | Camera lock, keeping cards and text inside the page |
| [`scroll.ts`](scroll.ts) | Scroll limits and scrolling content into view |

Margins, gutters and scroll insets are configured in [`config.ts`](config.ts)
(`CARD_GRID`, `SCROLL_INSET_*`). Everything is wired up in
[`atlas_provider.tsx`](atlas_provider.tsx)'s `onMount`.

## Camera

Every camera write passes through one `beforeChange` handler that holds `x` at
0 and zoom at 1, and limits `y` to the content. That covers the wheel, pinch,
hand tool, edge scrolling and animations. tldraw's zoom actions, including
their shortcuts, are disabled in `config.ts`. Maps inside chart cards keep
their own zoom.

## New cards

- The first card of a set arriving together (a query result, a paste) opens a
  row at the left margin, below every existing card.
- Each following card sits to the right of the previous one, unless it would
  cross the right edge. Then it opens a new row.
- A card wider than the layout area is narrowed to fit it.

Only the first card of a set is scrolled into view.

## Flow

Whenever a card is created, deleted, moved or resized, or the viewport's width
changes, all cards are laid out again in reading order (row by row, left to
right). Positions on the page are the only record of that order, so undo, redo
and import need nothing extra.

- **Row breaks**: the first card of a set carries `meta.opensRow`, which keeps
  each query on rows of its own.
- **Widths**: a card narrowed to fit remembers its preferred width in `meta`
  and grows back when there is room, unless the user resized it since.
- **Undo**: cards displaced by a drag, resize or delete return with it. Layout
  caused by the window or by content changing height is not a step.

## Dragging

A dragged card follows the pointer while the others make room for it: it takes
the slot closest to where it is held, and the cards from there on shift to the
side or wrap below. On release it drops into that slot. Taking the first slot
of a row takes over its row break; a card held below every row gets a new one.
Several selected cards move as one block.

tldraw always holds a card's real position, on the shape element. Motion only
animates the card inside it, as an offset and distortion that end at zero, so
the two never write to the same style. See
[`use_card_motion.ts`](../../elements/card/use_card_motion.ts).

Free text is not part of the flow. It can sit anywhere, but is held inside the
page and wraps once it fills the width.

## Clones (copy / paste / duplicate)

Cards created outside the `add` flow (`meta.originId` differs from the shape's
own id) are positioned in a `beforeCreate` handler, following the rules above.

- **Alt-drag duplicates** are dragged like any other card.
- **tldraw's paste re-centering is vetoed.** tldraw moves a paste that lands
  off-screen to the viewport's center, which would tear cards off their row.
  Cards placed in the current synchronous task are immune to position changes.
  Side effect: "paste at cursor" also joins the rows.

## Known trade-offs (deliberate)

- **No free placement**: cards can be reordered, not parked at a position.
  Nudging one with the arrow keys returns it to its slot.
- **Auto-height timing**: cards are created at their variant's maximum height
  and shrink to content after first paint, so the rows below move up then.
