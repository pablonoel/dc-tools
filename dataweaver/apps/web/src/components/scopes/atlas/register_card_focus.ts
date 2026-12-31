import type { Editor, TLShapeId } from 'tldraw';
import { useAtlasStore } from '~/store';
import { canFitInView, scrollIntoView } from './scroll';

/**
 * When the store's `focusTarget` is set, scroll the minimum distance that
 * shows both the source card (that triggered the action) and the target card,
 * then select the target.
 *
 * If the shape doesn't exist yet (new chart still being created through the
 * async sync pipeline), wait for it to appear via a one-shot afterCreate
 * handler.
 *
 * Returns the cleanup that unsubscribes the watcher.
 */
export const registerCardFocus = (editor: Editor): (() => void) => {
  let cleanupAfterCreate: (() => void) | null = null;

  const focusOnShape = (targetId: TLShapeId, sourceId: TLShapeId) => {
    const target = editor.getShapePageBounds(targetId);
    if (!target) return;

    const source = editor.getShapePageBounds(sourceId);
    const combined = source
      ? {
          minY: Math.min(source.minY, target.minY),
          maxY: Math.max(source.maxY, target.maxY),
        }
      : target;

    // Show both cards when they fit on screen together, else just the target
    scrollIntoView(editor, canFitInView(editor, combined) ? combined : target);

    editor.select(targetId);
  };

  const unsubscribe = useAtlasStore.subscribe(
    (state) => state.focusTarget,
    (focusTarget) => {
      if (!focusTarget) return;

      // Clear any pending afterCreate from a previous focus
      cleanupAfterCreate?.();
      cleanupAfterCreate = null;

      const targetId = focusTarget.shapeId as TLShapeId;
      const sourceId = focusTarget.sourceShapeId as TLShapeId;

      if (editor.getShapePageBounds(targetId)) {
        // Shape already exists — focus immediately
        focusOnShape(targetId, sourceId);
      } else {
        let isDisposed = false;
        let cleanup: (() => void) | null = null;
        // Shape not yet on canvas — wait for it to be created
        cleanup = editor.sideEffects.registerAfterCreateHandler(
          'shape',
          (shape) => {
            if (shape.id === targetId && !isDisposed) {
              isDisposed = true;
              cleanup?.();
              focusOnShape(targetId, sourceId);
            }
          },
        );
        cleanupAfterCreate = () => {
          isDisposed = true;
          cleanup?.();
        };
      }

      useAtlasStore.getState().cardClearFocusTarget();
    },
  );

  return () => {
    unsubscribe();
    cleanupAfterCreate?.();
  };
};
