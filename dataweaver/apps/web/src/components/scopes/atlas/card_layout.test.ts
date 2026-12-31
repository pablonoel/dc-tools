import type { Editor } from 'tldraw';
import { describe, expect, it } from 'vitest';
import {
  containCard,
  type FlowCard,
  fitCardWidth,
  flowCards,
  insertCards,
  type LayoutArea,
  removeCards,
  resolveLayoutArea,
  sortByReadingOrder,
} from './card_layout';

const AREA: LayoutArea = { left: 20, right: 1020, width: 1000, gutter: 40 };
const TOP = 100;

const card = (
  id: string,
  x: number,
  y: number,
  w: number,
  opensRow = false,
): FlowCard<string> => ({ id, bounds: { x, y, w, h: 200 }, opensRow });

const positions = (cards: FlowCard<string>[]) =>
  cards.map(({ id, bounds }) => [id, bounds.x, bounds.y]);

describe('flowCards', () => {
  // Test: Wrapping on width.
  // Situation: Three cards on one row, with room for only two.
  // Expectation: The third opens a new row at the left edge.
  it('wraps a card that would cross the right edge', () => {
    const placed = flowCards(
      [card('a', 0, 0, 450), card('b', 500, 0, 450), card('c', 1000, 0, 450)],
      AREA,
      TOP,
    );

    expect(positions(placed)).toEqual([
      ['a', 20, 100],
      ['b', 510, 100],
      ['c', 20, 340],
    ]);
  });

  // Test: Growing back after wrapping.
  // Situation: Cards wrapped by a narrow area are laid out in a wide one.
  // Expectation: They return to a single row in their original order.
  it('returns cards to one row when the area widens', () => {
    const cards = [
      card('a', 0, 0, 450),
      card('b', 500, 0, 450),
      card('c', 1000, 0, 450),
    ];
    const wide = { ...AREA, right: 2020, width: 2000 };

    const placed = flowCards(flowCards(cards, AREA, TOP), wide, TOP);

    expect(placed.map(({ id }) => id)).toEqual(['a', 'b', 'c']);
    expect(new Set(placed.map(({ bounds }) => bounds.y)).size).toBe(1);
  });

  // Test: Explicit row breaks.
  // Situation: A card marked to open a row would fit on the current one.
  // Expectation: It starts a new row anyway.
  it('starts a new row at a card that opens one', () => {
    const placed = flowCards(
      [card('a', 0, 0, 200), card('b', 0, 300, 200, true)],
      AREA,
      TOP,
    );

    expect(positions(placed)).toEqual([
      ['a', 20, 100],
      ['b', 20, 340],
    ]);
  });
});

describe('sortByReadingOrder', () => {
  // Test: Slightly misaligned cards.
  // Situation: The left card sits a little lower than the one on its right.
  // Expectation: They still read left to right, not by exact height.
  it('treats slightly misaligned cards as one row', () => {
    const sorted = sortByReadingOrder([
      card('right', 500, 0, 300),
      card('left', 0, 20, 300),
    ]);

    expect(sorted.map(({ id }) => id)).toEqual(['left', 'right']);
  });
});

describe('dragging a card', () => {
  // Slots: a (20, 100), b (360, 100), c (700, 100), d (20, 340)
  const start = flowCards(
    [
      card('a', 0, 0, 300),
      card('b', 0, 0, 300),
      card('c', 0, 0, 300),
      card('d', 0, 0, 300, true),
    ],
    AREA,
    TOP,
  );

  const dragTo = (id: string, x: number, y: number) => {
    const dragged = start
      .filter((entry) => entry.id === id)
      .map((entry) => ({ ...entry, bounds: { ...entry.bounds, x, y } }));
    const others = removeCards(start, new Set([id]));
    return flowCards(insertCards(others, dragged, AREA, TOP), AREA, TOP);
  };

  // Test: Releasing a card where it started.
  // Situation: Each card is held a few pixels from its own slot.
  // Expectation: Nothing moves.
  it('changes nothing near its own slot', () => {
    for (const { id, bounds } of start) {
      expect(positions(dragTo(id, bounds.x + 5, bounds.y + 5))).toEqual(
        positions(start),
      );
    }
  });

  // Test: Taking another card's place.
  // Situation: The third card is held over the first.
  // Expectation: It takes that slot and the others shift to the side.
  it('takes the slot it is held over and shifts the rest', () => {
    expect(positions(dragTo('c', 40, 110))).toEqual([
      ['c', 20, 100],
      ['a', 360, 100],
      ['b', 700, 100],
      ['d', 20, 340],
    ]);
  });

  // Test: Displacing a card from a full row.
  // Situation: A card from the second row is held over the first slot.
  // Expectation: The last card of the full row moves below.
  it('moves the overflow of a full row below', () => {
    expect(positions(dragTo('d', 20, 100))).toEqual([
      ['d', 20, 100],
      ['a', 360, 100],
      ['b', 700, 100],
      ['c', 20, 340],
    ]);
  });

  // Test: Taking the start of a row.
  // Situation: The first card is held over the card that opens row two.
  // Expectation: It opens that row and the displaced card sits beside it.
  it('can take the first slot of a later row', () => {
    expect(positions(dragTo('a', 20, 340))).toEqual([
      ['b', 20, 100],
      ['c', 360, 100],
      ['a', 20, 340],
      ['d', 360, 340],
    ]);
  });

  // Test: Dropping into empty space at the bottom.
  // Situation: A card is held below every row.
  // Expectation: It gets a row of its own.
  it('opens a new row below the last one', () => {
    expect(positions(dragTo('a', 20, 600))).toEqual([
      ['b', 20, 100],
      ['c', 360, 100],
      ['d', 20, 340],
      ['a', 20, 580],
    ]);
  });
});

describe('fitCardWidth', () => {
  // Test: Shrinking and restoring a width.
  // Situation: A 1200px card is capped, then the area widens again.
  // Expectation: The card gets its original width back.
  it('restores the preferred width once it fits', () => {
    const capped = fitCardWidth(1200, {}, AREA);
    expect(capped.w).toBe(1000);

    const restored = fitCardWidth(capped.w, capped.meta, {
      ...AREA,
      width: 1500,
    });
    expect(restored.w).toBe(1200);
  });

  // Test: User resize after a cap.
  // Situation: The user sets a capped card to 500px before the area widens.
  // Expectation: Their width wins over the remembered one.
  it('keeps a width the user chose after the cap', () => {
    const { meta } = fitCardWidth(1200, {}, AREA);

    expect(fitCardWidth(500, meta, { ...AREA, width: 1500 }).w).toBe(500);
  });
});

describe('containCard', () => {
  const start = { x: 100, y: 200, w: 400, h: 200 };

  // Test: Dragging past each edge.
  // Situation: A card is moved beyond the left, right and top limits.
  // Expectation: It stops at the edge with its size unchanged.
  it('keeps a moved card inside the area', () => {
    const move = (x: number, y: number) =>
      containCard(start, { ...start, x, y }, AREA, TOP);

    expect(move(-500, 200)).toEqual({ ...start, x: 20 });
    expect(move(5000, 200)).toEqual({ ...start, x: 620 });
    expect(move(100, -50)).toEqual({ ...start, y: 100 });
  });

  // Test: Resizing past each edge.
  // Situation: The right, then the left, handle is dragged out of the area.
  // Expectation: The dragged side stops at the edge; the other stays put.
  it('stops a resize at the edge it hits', () => {
    expect(containCard(start, { ...start, w: 3000 }, AREA, TOP)).toEqual({
      ...start,
      w: 920,
    });
    expect(
      containCard(start, { ...start, x: -200, w: 700 }, AREA, TOP),
    ).toEqual({ ...start, x: 20, w: 480 });
  });
});

describe('resolveLayoutArea', () => {
  // Test: Area across viewport sizes.
  // Situation: Phone, tablet, laptop and wide desktop widths.
  // Expectation: The area stays inside the viewport and grows with it.
  it('spans the viewport between its margins', () => {
    const areas = [320, 768, 1280, 2560].map((width) => {
      const editor = { getViewportScreenBounds: () => ({ width }) };
      const area = resolveLayoutArea(editor as unknown as Editor);
      expect(area.left).toBeGreaterThan(0);
      expect(area.right).toBeLessThan(width);
      return area.width;
    });

    expect(areas).toEqual([...areas].sort((a, b) => a - b));
  });
});
