import type { Editor } from 'tldraw';
import {
  KEEP_IN_VIEW_ANIMATION,
  SCROLL_INSET_BOTTOM,
  SCROLL_INSET_TOP,
} from './config';

/** Limit a scroll offset to the canvas's content. */
export const clampScrollTop = (editor: Editor, scrollTop: number): number => {
  const contentBottom = editor.getCurrentPageBounds()?.maxY ?? 0;
  const viewportHeight = editor.getViewportScreenBounds().height;
  const max = Math.max(0, contentBottom + SCROLL_INSET_BOTTOM - viewportHeight);
  return Math.min(Math.max(scrollTop, 0), max);
};

/** Vertical extent to bring into view, in page space. */
interface VerticalSpan {
  minY: number;
  maxY: number;
}

/** Whether a span fits between the controls and the prompt. */
export const canFitInView = (editor: Editor, span: VerticalSpan): boolean => {
  const available =
    editor.getViewportScreenBounds().height -
    SCROLL_INSET_TOP -
    SCROLL_INSET_BOTTOM;
  return span.maxY - span.minY <= available;
};

/**
 * Scroll the minimum distance that brings a span into view. One too tall to
 * fit is aligned to its top.
 */
export const scrollIntoView = (editor: Editor, span: VerticalSpan): void => {
  const scrollTop = -editor.getCamera().y;
  const viewportHeight = editor.getViewportScreenBounds().height;

  const highest = span.maxY + SCROLL_INSET_BOTTOM - viewportHeight;
  const lowest = span.minY - SCROLL_INSET_TOP;
  const target = clampScrollTop(
    editor,
    Math.min(Math.max(scrollTop, highest), lowest),
  );
  if (target === scrollTop) return;

  editor.setCamera(
    { x: 0, y: -target, z: 1 },
    { animation: KEEP_IN_VIEW_ANIMATION },
  );
};
