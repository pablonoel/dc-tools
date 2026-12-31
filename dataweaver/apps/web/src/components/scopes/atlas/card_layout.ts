/**
 * The page area cards live in, and the pure layout rules that keep them inside
 * it. The canvas is never zoomed and never scrolls sideways, so page x and
 * screen x are the same thing and the viewport's width is the page's width.
 * See `PLACEMENT.md`.
 */

import type { Editor, JsonObject } from 'tldraw';
import { CARD_GRID } from './config';
import type { CardBounds } from './helpers';

/** The horizontal span cards may occupy, plus the gap between them. */
export interface LayoutArea {
  left: number;
  right: number;
  width: number;
  gutter: number;
}

/** The layout area for the current viewport width. */
export const resolveLayoutArea = (editor: Editor): LayoutArea => {
  const viewportWidth = editor.getViewportScreenBounds().width;

  const { gutter, marginLeft, marginRight } =
    viewportWidth >= CARD_GRID.laptop.breakpoint
      ? CARD_GRID.laptop
      : viewportWidth >= CARD_GRID.tablet.breakpoint
        ? CARD_GRID.tablet
        : CARD_GRID.mobile;

  const right = viewportWidth - marginRight;
  return { left: marginLeft, right, width: right - marginLeft, gutter };
};

interface FittedWidth {
  w: number;
  meta: JsonObject;
}

/**
 * Cap a card's width to the area. The width it wanted is kept in `meta`, so
 * the card grows back when the viewport does. `fittedW` records what we capped
 * it to: once the user resizes the card the two differ, and their width wins.
 */
export const fitCardWidth = (
  w: number,
  meta: JsonObject,
  area: LayoutArea,
): FittedWidth => {
  const preferredW =
    meta.fittedW === w && typeof meta.preferredW === 'number'
      ? meta.preferredW
      : w;
  if (preferredW <= area.width) return { w: preferredW, meta };

  return { w: area.width, meta: { ...meta, preferredW, fittedW: area.width } };
};

/**
 * Keep a moved or resized card inside the area. A resize stops at the edge it
 * hits; a move slides the card back in at its current width.
 */
export const containCard = (
  previous: CardBounds,
  next: CardBounds,
  area: LayoutArea,
  top: number,
): CardBounds => {
  let { x, w } = next;

  if (w !== previous.w) {
    const right = Math.min(x + w, area.right);
    x = Math.max(x, area.left);
    // Only trust the edges while they leave a card between them
    w = right > x ? right - x : w;
  }

  w = Math.min(w, area.width);
  x = Math.min(Math.max(x, area.left), area.right - w);
  return { x, y: Math.max(next.y, top), w, h: next.h };
};

/** A card to lay out. */
export interface FlowCard<TId> {
  id: TId;
  bounds: CardBounds;
  /** Start a new row at this card even if the current one has room. */
  opensRow: boolean;
}

/** Sort cards into reading order: row by row, then left to right. */
export const sortByReadingOrder = <TId>(
  cards: FlowCard<TId>[],
): FlowCard<TId>[] => {
  const byTop = [...cards].sort((a, b) => a.bounds.y - b.bounds.y);

  const rows: FlowCard<TId>[][] = [];
  for (const card of byTop) {
    const row = rows[rows.length - 1];
    const first = row?.[0]?.bounds;
    // A nudged card no longer shares its row's exact top, so a card belongs to
    // the row when it starts above the middle of the row's first card
    if (row && first && card.bounds.y < first.y + first.h / 2) row.push(card);
    else rows.push([card]);
  }

  return rows.flatMap((row) => row.sort((a, b) => a.bounds.x - b.bounds.x));
};

/**
 * Lay ordered cards out like text: left to right, wrapping to a new row when
 * the next card would cross the area's right edge. Rows start below the
 * tallest card of the row above, so cards never overlap. Widths are expected
 * to fit the area already.
 */
export const flowCards = <TId>(
  cards: FlowCard<TId>[],
  area: LayoutArea,
  top: number,
): FlowCard<TId>[] => {
  let x = area.left;
  let y = top;
  let rowBottom = top;

  return cards.map((card, index) => {
    const { w, h } = card.bounds;

    if (index > 0 && (card.opensRow || x + w > area.right)) {
      x = area.left;
      y = rowBottom + area.gutter;
    }

    const placed = { ...card, bounds: { x, y, w, h } };
    x += w + area.gutter;
    rowBottom = Math.max(rowBottom, y + h);
    return placed;
  });
};

/** Take cards out of the order, keeping the row breaks they carried. */
export const removeCards = <TId>(
  cards: FlowCard<TId>[],
  removed: ReadonlySet<TId>,
): FlowCard<TId>[] => {
  const kept: FlowCard<TId>[] = [];
  let hasPendingBreak = false;

  for (const card of cards) {
    if (removed.has(card.id)) {
      hasPendingBreak ||= card.opensRow;
      continue;
    }
    kept.push({ ...card, opensRow: card.opensRow || hasPendingBreak });
    hasPendingBreak = false;
  }

  return kept;
};

/**
 * Insert dragged cards into the order at the slot closest to where the first
 * of them is being held. The result depends only on that position, so cards
 * can't flicker between two arrangements while the pointer is still.
 *
 * ponytail: tries every slot, O(n²) per pointer move; index rows by y if
 * canvases grow past a few hundred cards.
 */
export const insertCards = <TId>(
  others: FlowCard<TId>[],
  dragged: FlowCard<TId>[],
  area: LayoutArea,
  top: number,
): FlowCard<TId>[] => {
  const [lead] = dragged;
  if (!lead) return others;

  const insertAt = (index: number, opensRow: boolean, next?: FlowCard<TId>) => [
    ...others.slice(0, index),
    ...dragged.map((card, position) => ({
      ...card,
      opensRow: position === 0 && opensRow,
    })),
    ...(next ? [next] : []),
    ...others.slice(next ? index + 1 : index),
  ];

  const candidates = others.flatMap((card, index) => {
    // Take the card's place, including its position at the start of a row
    const takesPlace = insertAt(index, card.opensRow, {
      ...card,
      opensRow: false,
    });
    // Or, ahead of a row break, join the end of the row above
    return card.opensRow && index > 0
      ? [takesPlace, insertAt(index, false)]
      : [takesPlace];
  });
  candidates.push(
    insertAt(others.length, false),
    insertAt(others.length, true),
  );

  let closest = others;
  let closestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const slot = flowCards(candidate, area, top).find(
      ({ id }) => id === lead.id,
    );
    if (!slot) continue;

    const distance = Math.hypot(
      slot.bounds.x - lead.bounds.x,
      slot.bounds.y - lead.bounds.y,
    );
    if (distance < closestDistance) {
      closest = candidate;
      closestDistance = distance;
    }
  }
  return closest;
};
