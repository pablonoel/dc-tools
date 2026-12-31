import type { Editor, TLShape } from 'tldraw';
import { containCard, resolveLayoutArea } from './card_layout';
import { SCROLL_INSET_TOP } from './config';
import { isCard, mapShapeToBounds } from './helpers';
import { clampScrollTop } from './scroll';

/** Keep free text inside the page area, wrapping it once it fills the width. */
const containText = (editor: Editor, shape: TLShape): void => {
  if (shape.type !== 'text') return;
  const bounds = editor.getShapePageBounds(shape.id);
  if (!bounds) return;

  const area = resolveLayoutArea(editor);
  const isTooWide = bounds.w > area.width + 1;
  const maxX = Math.max(area.left, area.right - bounds.w);
  const x = Math.min(Math.max(bounds.x, area.left), maxX);
  const y = Math.max(bounds.y, 0);
  const isContained =
    Math.abs(x - bounds.x) < 1 && Math.abs(y - bounds.y) < 1 && !isTooWide;
  if (isContained) return;

  editor.updateShape({
    id: shape.id,
    type: 'text',
    x: shape.x + x - bounds.x,
    y: shape.y + y - bounds.y,
    ...(isTooWide && {
      props: { autoSize: false, w: area.width / shape.props.scale },
    }),
  });
};

/**
 * Make the canvas behave like a page: fixed at 100%, scrolling vertically
 * only, with all content kept within the viewport's width. Returns the cleanup.
 */
export const registerViewportFit = (editor: Editor): (() => void) => {
  // Every way of moving the camera (wheel, pinch, hand tool, edge scrolling,
  // animation) ends in a write to this record, so this one guard covers them
  const cleanupCamera = editor.sideEffects.registerBeforeChangeHandler(
    'camera',
    (previous, next) => {
      const y = -clampScrollTop(editor, -next.y);
      if (previous.x === 0 && previous.y === y && previous.z === 1) {
        return previous;
      }
      return { ...next, x: 0, y, z: 1 };
    },
  );

  const cleanupContain = editor.sideEffects.registerBeforeChangeHandler(
    'shape',
    (previous, next) => {
      if (!isCard(previous) || !isCard(next)) return next;

      const from = mapShapeToBounds(previous);
      const to = mapShapeToBounds(next);
      if (from.x === to.x && from.y === to.y && from.w === to.w) return next;

      const { x, y, w } = containCard(
        from,
        to,
        resolveLayoutArea(editor),
        SCROLL_INSET_TOP,
      );
      if (x === to.x && y === to.y && w === to.w) return next;
      return { ...next, x, y, props: { ...next.props, w } };
    },
  );

  const cleanupChanged = editor.sideEffects.registerAfterChangeHandler(
    'shape',
    (_previous, next) => containText(editor, next),
  );

  const cleanupCreated = editor.sideEffects.registerAfterCreateHandler(
    'shape',
    (shape) => containText(editor, shape),
  );

  // Deleting the last rows can leave the view past the end of the content
  const cleanupDeleted = editor.sideEffects.registerAfterDeleteHandler(
    'shape',
    () => {
      const { y } = editor.getCamera();
      const clamped = -clampScrollTop(editor, -y);
      if (clamped !== y) editor.setCamera({ x: 0, y: clamped, z: 1 });
    },
  );

  const resized = () => {
    for (const shape of editor.getCurrentPageShapes()) {
      containText(editor, shape);
    }
  };
  editor.on('resize', resized);

  return () => {
    cleanupCamera();
    cleanupContain();
    cleanupChanged();
    cleanupCreated();
    cleanupDeleted();
    editor.off('resize', resized);
  };
};
