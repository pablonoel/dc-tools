/**
 * Card placement: where new cards land on the canvas, and the scroll that
 * reveals them. See `PLACEMENT.md`.
 */

import type { Editor, TLShapeId } from 'tldraw';
import { fitCardWidth, resolveLayoutArea } from './card_layout';
import { SCROLL_INSET_TOP } from './config';
import {
  type CardBounds,
  type CardSize,
  isCard,
  mapShapeToBounds,
} from './helpers';
import { scrollIntoView } from './scroll';

/** A card in the current row: its shape id plus its footprint at placement. */
interface RowEntry {
  id: TLShapeId;
  bounds: CardBounds;
}

/** Bounds for a card about to be created, given the row in progress. */
const nextSlot = (
  editor: Editor,
  size: CardSize,
  row: RowEntry[],
): CardBounds => {
  const area = resolveLayoutArea(editor);
  const w = Math.min(size.w, area.width);
  const cards = editor
    .getCurrentPageShapes()
    .filter(isCard)
    .map(mapShapeToBounds);

  // Room in the row: sit beside the previous card
  const first = row[0];
  const last = row[row.length - 1];
  if (first && last) {
    const x = last.bounds.x + last.bounds.w + area.gutter;
    if (x + w <= area.right) return { x, y: first.bounds.y, w, h: size.h };
  }

  // New row, below everything. The tracked row counts too: siblings of an
  // in-flight paste aren't on the page until the whole operation commits
  const bottoms = [...cards, ...row.map(({ bounds }) => bounds)].map(
    ({ y, h }) => y + h,
  );
  const y =
    bottoms.length > 0 ? Math.max(...bottoms) + area.gutter : SCROLL_INSET_TOP;
  return { x: area.left, y, w, h: size.h };
};

export interface CardPlacement {
  /**
   * Get the bounds for a card about to be created. Pass `opensRow` for the
   * first card of a set arriving together: it starts a row of its own and the
   * rest flow after it. The width is capped to fit the viewport.
   */
  place(id: TLShapeId, size: CardSize, opensRow: boolean): CardBounds;

  /** Unregister every placement side effect and drop tracked state. */
  cleanup(): void;
}

/**
 * The card placement system: positions new cards and clones, vetoes tldraw's
 * paste re-centering, and scrolls to created cards.
 */
export const registerCardPlacement = (editor: Editor): CardPlacement => {
  let row: RowEntry[] = [];

  const place = (
    id: TLShapeId,
    size: CardSize,
    opensRow: boolean,
  ): CardBounds => {
    // Re-read the row so moves, resizes and deletions are respected. Entries
    // of an in-flight paste aren't on the page yet and keep their own bounds
    const current = opensRow
      ? []
      : row.flatMap((entry) => {
          const shape = editor.getShape(entry.id);
          if (shape?.type === 'card') {
            return [{ ...entry, bounds: mapShapeToBounds(shape) }];
          }
          return pastedThisTask.has(entry.id) ? [entry] : [];
        });

    const bounds = nextSlot(editor, size, current);
    const continuesRow = bounds.y === current[0]?.bounds.y;
    row = [...(continuesRow ? current : []), { id, bounds }];
    return bounds;
  };

  // Cards pasted within the current task. tldraw's paste re-centers shapes
  // that land fully off-screen right after creating them, which would tear
  // a card off its row — the veto below blocks that. A paste is fully
  // synchronous and has no 'finished' hook, so a queued microtask expires
  // each guard exactly when the operation ends
  const pastedThisTask = new Set<TLShapeId>();

  // Clones (copy/paste, duplicate) flow into rows as they're created —
  // except alt-drag duplicates, which the user's pointer is placing
  const cleanupPlaceClones = editor.sideEffects.registerBeforeCreateHandler(
    'shape',
    (shape) => {
      if (
        // Ignore non-card shapes
        shape.type !== 'card' ||
        // Or if the shape is its own origin (new card, not a clone)
        shape.meta.originId === shape.id ||
        // Or if the user is actively dragging something in canvas
        editor.isIn('select.translating')
      ) {
        return shape;
      }

      const opensRow = pastedThisTask.size === 0;
      pastedThisTask.add(shape.id);
      queueMicrotask(() => pastedThisTask.delete(shape.id));

      const { w, meta } = fitCardWidth(
        shape.props.w,
        shape.meta,
        resolveLayoutArea(editor),
      );
      const { x, y } = place(shape.id, { w, h: shape.props.h }, opensRow);
      return {
        ...shape,
        x,
        y,
        meta: { ...meta, opensRow },
        props: { ...shape.props, w },
      };
    },
  );

  // Veto tldraw's re-centering of pastes that land off-screen: placement is
  // authoritative, the view goes to the card rather than the card to it
  const cleanupKeepPlacement = editor.sideEffects.registerBeforeChangeHandler(
    'shape',
    (previous, next) => {
      if (
        // Ignore non-card shapes
        next.type !== 'card' ||
        // Or cards that weren't pasted within the current task
        !pastedThisTask.has(next.id) ||
        // Or changes that don't touch the card's position
        (previous.x === next.x && previous.y === next.y)
      ) {
        return next;
      }

      return { ...next, x: previous.x, y: previous.y };
    },
  );

  // Whether a reveal already ran this task. A set of cards arriving at once
  // scrolls to its first card only. The flag expires with the task's
  // microtasks, so the next set reveals its own first card
  let hasRevealedThisTask = false;

  const cleanupRevealCreated = editor.sideEffects.registerAfterCreateHandler(
    'shape',
    (shape) => {
      if (shape.type !== 'card' || hasRevealedThisTask) return;

      hasRevealedThisTask = true;
      queueMicrotask(() => {
        hasRevealedThisTask = false;
      });

      scrollIntoView(editor, {
        minY: shape.y,
        maxY: shape.y + shape.props.h,
      });
    },
  );

  return {
    place,
    cleanup() {
      cleanupPlaceClones();
      cleanupKeepPlacement();
      cleanupRevealCreated();
      row = [];
      pastedThisTask.clear();
    },
  };
};
