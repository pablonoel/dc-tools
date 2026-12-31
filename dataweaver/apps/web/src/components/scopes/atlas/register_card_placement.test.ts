import { createShapeId, type Editor, type TLShapeId } from 'tldraw';
import { beforeEach, describe, expect, it } from 'vitest';
import { resolveLayoutArea } from './card_layout';
import { CARD_GRID, SCROLL_INSET_TOP } from './config';
import type { CardBounds, CardSize } from './helpers';
import { registerCardPlacement } from './register_card_placement';

const TABLE: CardSize = { w: 650, h: 500 };
const CHART: CardSize = { w: 420, h: 720 };

const LAPTOP_WIDTH = 1920;
const MOBILE_WIDTH = 400;
const { gutter: GUTTER, marginLeft: LEFT } = CARD_GRID.laptop;

interface StubShape {
  id: TLShapeId;
  type: 'card';
  x: number;
  y: number;
  props: CardSize;
  meta?: { originId: TLShapeId };
}

/** Stands in for the unregister callback each side effect returns. */
const noop = () => undefined;

/**
 * The slice of the editor that placement reads. Shapes are published only
 * once the whole batch has been through `beforeCreate`, as tldraw does: a
 * card created in a multi-shape operation cannot see its siblings.
 */
const stubEditor = (screenWidth: number) => {
  const shapes: StubShape[] = [];
  const beforeCreate: ((shape: StubShape) => StubShape)[] = [];

  const editor = {
    getViewportScreenBounds: () => ({ width: screenWidth, height: 1080 }),
    getCurrentPageShapes: () => shapes,
    getShape: (id: TLShapeId) => shapes.find((shape) => shape.id === id),
    isIn: () => false,
    createShapes: (batch: StubShape[]) => {
      const created = batch.map((shape) =>
        beforeCreate.reduce((next, handler) => handler(next), shape),
      );
      shapes.push(...created);
      return created;
    },
    sideEffects: {
      registerBeforeCreateHandler: (
        _type: string,
        handler: (shape: StubShape) => StubShape,
      ) => {
        beforeCreate.push(handler);
        return noop;
      },
      registerBeforeChangeHandler: () => noop,
      registerAfterChangeHandler: () => noop,
      registerAfterCreateHandler: () => noop,
      registerAfterDeleteHandler: () => noop,
    },
  };

  return {
    editor: editor as unknown as Editor,
    shapes,
    /** Publish a card to the store, as tldraw does once a create commits. */
    commit: (id: TLShapeId, bounds: CardBounds) => {
      shapes.push({
        id,
        type: 'card',
        x: bounds.x,
        y: bounds.y,
        props: { w: bounds.w, h: bounds.h },
      });
    },
    /**
     * Paste or duplicate a set of cards, the way tldraw does: one
     * `createShapes` call carrying every clone. Returns where they landed.
     */
    createClones: (sizes: CardSize[]): CardBounds[] => {
      const origin = createShapeId('origin');
      const batch = sizes.map((size, index) => ({
        id: createShapeId(`clone-${index}`),
        type: 'card' as const,
        x: 0,
        y: 0,
        props: size,
        meta: { originId: origin },
      }));

      return editor
        .createShapes(batch)
        .map((shape) => ({ x: shape.x, y: shape.y, ...shape.props }));
    },
  };
};

const overlaps = (a: CardBounds, b: CardBounds): boolean =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

describe('registerCardPlacement', () => {
  let canvas: ReturnType<typeof stubEditor>;

  beforeEach(() => {
    canvas = stubEditor(LAPTOP_WIDTH);
  });

  // Test: First card on an empty canvas.
  // Situation: No cards exist yet.
  // Expectation: The card starts at the left margin, clear of the controls.
  it('starts at the top left when the canvas is empty', () => {
    const placement = registerCardPlacement(canvas.editor);

    const bounds = placement.place(createShapeId('a'), TABLE, true);

    expect(bounds).toEqual({ x: LEFT, y: SCROLL_INSET_TOP, ...TABLE });
  });

  // Test: A query's usual three cards on a full HD screen.
  // Situation: Table, notes and chart arrive together at 1920px.
  // Expectation: All three share one row that fits the viewport.
  it('fits table, notes and chart on one row at 1920px', () => {
    const placement = registerCardPlacement(canvas.editor);

    const placed = [TABLE, TABLE, CHART].map((size, index) => {
      const id = createShapeId(`card-${index}`);
      const bounds = placement.place(id, size, index === 0);
      canvas.commit(id, bounds);
      return bounds;
    });

    expect(new Set(placed.map(({ y }) => y)).size).toBe(1);
    const { right } = resolveLayoutArea(canvas.editor);
    for (const { x, w } of placed) expect(x + w).toBeLessThanOrEqual(right);
  });

  // Test: Cards wider than the viewport.
  // Situation: Two default-width tables arrive on a phone.
  // Expectation: Both shrink to the available width and stack.
  it('shrinks and stacks cards on a narrow viewport', () => {
    const mobile = stubEditor(MOBILE_WIDTH);
    const placement = registerCardPlacement(mobile.editor);
    const { left, width } = resolveLayoutArea(mobile.editor);

    const first = placement.place(createShapeId('a'), TABLE, true);
    mobile.commit(createShapeId('a'), first);
    const second = placement.place(createShapeId('b'), TABLE, false);

    expect([first.x, second.x]).toEqual([left, left]);
    expect([first.w, second.w]).toEqual([width, width]);
    expect(second.y).toBeGreaterThanOrEqual(first.y + first.h);
  });

  // Test: A new row clears a card the user dragged below the others.
  // Situation: One card sits at the top, another far down the page.
  // Expectation: The next set lands below the lowest card, not beside it.
  it('starts a new row below the lowest card on the canvas', () => {
    const placement = registerCardPlacement(canvas.editor);

    canvas.commit(createShapeId('existing'), { x: LEFT, y: 0, ...TABLE });
    canvas.commit(createShapeId('dragged'), { x: LEFT, y: 4000, ...TABLE });

    const { x, y } = placement.place(createShapeId('new'), TABLE, true);

    expect({ x, y }).toEqual({ x: LEFT, y: 4000 + TABLE.h + GUTTER });
  });

  // Test: A paste wider than the viewport wraps without overlapping itself.
  // Situation: Four cards arrive in one `createShapes` call, so none of them
  //   reaches the store before the next is placed.
  // Expectation: No two clones overlap and none crosses the right edge.
  it('wraps a multi-card paste', () => {
    registerCardPlacement(canvas.editor);
    canvas.commit(createShapeId('existing'), { x: LEFT, y: 0, ...TABLE });

    const placed = canvas.createClones([TABLE, TABLE, TABLE, TABLE]);

    const { right } = resolveLayoutArea(canvas.editor);
    for (const [index, clone] of placed.entries()) {
      expect(clone.x + clone.w).toBeLessThanOrEqual(right);
      for (const sibling of placed.slice(index + 1)) {
        expect(overlaps(clone, sibling)).toBe(false);
      }
    }
    expect(new Set(placed.map(({ y }) => y)).size).toBe(2);
  });

  // Test: One row per set of cards.
  // Situation: Two sets arrive back to back with room left in the first row.
  // Expectation: The second set opens its own row.
  it('gives each set its own row', () => {
    const placement = registerCardPlacement(canvas.editor);

    const first = placement.place(createShapeId('a'), CHART, true);
    canvas.commit(createShapeId('a'), first);
    const second = placement.place(createShapeId('b'), CHART, true);

    expect(second.x).toBe(first.x);
    expect(second.y).toBeGreaterThan(first.y);
  });
});
