import {
  type Editor,
  react,
  type TLShapeId,
  unsafe__withoutCapture,
} from 'tldraw';
import { cardGesture } from '~/components/elements/card/use_card_motion';
import { isDragHandleActive } from '~/hooks/use_shape_drag_handle';
import {
  type FlowCard,
  fitCardWidth,
  flowCards,
  insertCards,
  removeCards,
  resolveLayoutArea,
  sortByReadingOrder,
} from './card_layout';
import { SCROLL_INSET_TOP } from './config';
import { isCard, mapShapeToBounds } from './helpers';

/** A drag or resize in progress. */
interface Gesture {
  type: 'drag' | 'resize';
  /** Reading order when it began; positions are in flux until it ends. */
  order: TLShapeId[];
}

const getGestureType = (editor: Editor): Gesture['type'] | null => {
  if (isDragHandleActive.get(editor) || editor.isIn('select.translating')) {
    return 'drag';
  }
  return editor.isIn('select.resizing') ? 'resize' : null;
};

/**
 * Keep every card in a slot, so cards never overlap: whenever one is created,
 * deleted, moved or resized, or the viewport's width changes, all of them are
 * laid out again. A dragged card follows the pointer while the others make
 * room for it, and drops into the slot it was held over.
 *
 * Positions on the page are the only record of the order, which is what lets
 * undo, redo and import restore it. Returns the cleanup.
 */
export const registerCardFlow = (editor: Editor): (() => void) => {
  let gesture: Gesture | null = null;
  let isLayingOut = false;
  let isStale = false;
  let hasDeleted = false;

  const readCards = () => {
    const area = resolveLayoutArea(editor);
    return editor
      .getCurrentPageShapes()
      .filter(isCard)
      .map((shape) => {
        const { w, meta } = fitCardWidth(shape.props.w, shape.meta, area);
        const card: FlowCard<TLShapeId> = {
          id: shape.id,
          bounds: { ...mapShapeToBounds(shape), w },
          opensRow: meta.opensRow === true,
        };
        return { shape, meta, card };
      });
  };

  const layOut = (options: { isGestureEnd: boolean }): void => {
    const area = resolveLayoutArea(editor);
    const entries = readCards();
    let ordered = sortByReadingOrder(entries.map(({ card }) => card));

    if (gesture) {
      const rank = new Map(gesture.order.map((id, index) => [id, index]));
      const last = gesture.order.length;
      ordered.sort(
        (a, b) => (rank.get(a.id) ?? last) - (rank.get(b.id) ?? last),
      );
    }

    // The dragged cards are the selected ones, whichever way they're dragged
    const dragged = new Set(
      gesture?.type === 'drag' ? editor.getSelectedShapeIds() : [],
    );
    if (dragged.size > 0) {
      ordered = insertCards(
        removeCards(ordered, dragged),
        ordered.filter(({ id }) => dragged.has(id)),
        area,
        SCROLL_INSET_TOP,
      );
    }

    const slots = new Map(
      flowCards(ordered, area, SCROLL_INSET_TOP).map((slot) => [slot.id, slot]),
    );
    const isGestureActive = gesture !== null && !options.isGestureEnd;

    const updates = entries.flatMap(({ shape, meta, card }) => {
      const slot = slots.get(shape.id);
      if (!slot || (isGestureActive && dragged.has(shape.id))) return [];

      const { x, y, w } = slot.bounds;
      // Row breaks move with the drop, not with every slot passed on the way
      const opensRow = isGestureActive ? card.opensRow : slot.opensRow;
      const isUnchanged =
        shape.x === x &&
        shape.y === y &&
        shape.props.w === w &&
        card.opensRow === opensRow &&
        meta === shape.meta;
      if (isUnchanged) return [];

      return [
        {
          id: shape.id,
          type: 'card' as const,
          x,
          y,
          props: { w },
          meta: { ...meta, opensRow },
        },
      ];
    });
    if (updates.length === 0) return;

    // Undoing a gesture or a delete also returns the cards it displaced.
    // Anything else follows from content or the window, so it isn't a step
    const history = gesture || hasDeleted ? 'record' : 'ignore';

    isLayingOut = true;
    try {
      editor.run(() => editor.updateShapes(updates), { history });
    } finally {
      isLayingOut = false;
    }
  };

  const syncGesture = (): void => {
    const type = getGestureType(editor);

    if (type && !gesture) {
      const order = sortByReadingOrder(readCards().map(({ card }) => card));
      gesture = { type, order: order.map(({ id }) => id) };
      cardGesture.set(editor, type);
    } else if (!type && gesture) {
      cardGesture.set(editor, 'settle');
      layOut({ isGestureEnd: true });
      gesture = null;
      cardGesture.set(editor, null);
    }
  };

  const cleanupGesture = react('track card gestures', () => {
    getGestureType(editor);
    unsafe__withoutCapture(syncGesture);
  });

  const cleanupCreated = editor.sideEffects.registerAfterCreateHandler(
    'shape',
    (shape) => {
      if (isCard(shape)) isStale = true;
    },
  );

  const cleanupChanged = editor.sideEffects.registerAfterChangeHandler(
    'shape',
    (previous, next) => {
      if (isLayingOut || !isCard(previous) || !isCard(next)) return;

      const from = mapShapeToBounds(previous);
      const to = mapShapeToBounds(next);
      isStale ||=
        from.x !== to.x ||
        from.y !== to.y ||
        from.w !== to.w ||
        from.h !== to.h;
    },
  );

  const cleanupDeleted = editor.sideEffects.registerAfterDeleteHandler(
    'shape',
    (shape) => {
      if (!isCard(shape)) return;
      isStale = true;
      hasDeleted = true;
    },
  );

  // Lay out once per operation, after all of its changes are in
  const cleanupCompleted = editor.sideEffects.registerOperationCompleteHandler(
    () => {
      if (!isStale || isLayingOut) return;
      isStale = false;

      syncGesture();
      layOut({ isGestureEnd: false });
      hasDeleted = false;
    },
  );

  const resized = () => layOut({ isGestureEnd: false });
  editor.on('resize', resized);

  return () => {
    cleanupGesture();
    cleanupCreated();
    cleanupChanged();
    cleanupDeleted();
    cleanupCompleted();
    editor.off('resize', resized);
    cardGesture.set(editor, null);
  };
};
