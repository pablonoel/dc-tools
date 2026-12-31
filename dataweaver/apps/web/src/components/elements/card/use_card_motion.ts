import {
  animate,
  type MotionValue,
  useIsomorphicLayoutEffect,
  useMotionValue,
  useSpring,
  useTransform,
  useVelocity,
} from 'motion/react';
import { type RefObject, useEffect, useRef } from 'react';
import { EditorAtom, type TLShapeId, useEditor, useValue } from 'tldraw';
import { useMatchMedia } from '~/hooks/use_match_media';

/**
 * What is currently rearranging the cards, if anything. `settle` covers the
 * final layout right after a drag or resize is released.
 */
export const cardGesture = new EditorAtom<'drag' | 'resize' | 'settle' | null>(
  'cardGesture',
  () => null,
);

/** Moves a card into its slot. */
const GLIDE_SPRING = { type: 'spring', stiffness: 420, damping: 32 } as const;

/** Picks a card up and puts it down. */
const LIFT_SPRING = { type: 'spring', stiffness: 500, damping: 22 } as const;

/** Lets the card wobble behind the pointer. Low damping makes it softer. */
const WOBBLE_SPRING = { stiffness: 260, damping: 14, mass: 0.6 } as const;

/** Drag speed, in px/s, at which the distortion reaches its maximum. */
const SPEED_MAX = 2400;

const LIFT_SCALE = 0.03;
const TILT_MAX = 2.5;
const SKEW_MAX = 5;
const STRETCH_MAX = 0.05;
const SQUASH_MAX = 0.05;

interface CardMotion {
  ref: RefObject<HTMLElement | null>;
  isDragged: boolean;
  style: {
    originY: number;
    scaleX: MotionValue<number>;
    scaleY: MotionValue<number>;
    rotate: MotionValue<number>;
    skewX: MotionValue<number>;
  };
}

/**
 * Animates a card on top of the position tldraw gives it.
 *
 * tldraw owns the shape element's transform and always writes the card's real
 * position to it. Motion only animates the card inside that element, so the two
 * never write to the same style, and at rest nothing is applied:
 *
 * - **Dragged**: the card is lifted, and swings and stretches with the speed of
 *   the drag.
 * - **Moved to another slot**: tldraw moves the shape at once. The card is
 *   offset back to where it was and springs from there into the slot.
 * - **Dropped**: it glides like any other card, and squashes as it lands.
 */
export const useCardMotion = (id: TLShapeId): CardMotion => {
  const editor = useEditor();
  const ref = useRef<HTMLElement>(null);
  const prefersMotion = useMatchMedia('prefers-motion');

  const isDragged = useValue(
    'is card dragged',
    () =>
      cardGesture.get(editor) === 'drag' &&
      editor.getSelectedShapeIds().includes(id),
    [editor, id],
  );

  // Distance from the slot the card is gliding to
  const offsetX = useMotionValue(0);
  const offsetY = useMotionValue(0);

  // Total distance dragged. Only its velocity matters
  const travelX = useMotionValue(0);
  const travelY = useMotionValue(0);
  const speedX = useSpring(useVelocity(travelX), WOBBLE_SPRING);
  const speedY = useSpring(useVelocity(travelY), WOBBLE_SPRING);

  const lift = useMotionValue(0);
  const squash = useMotionValue(0);

  // The card hangs from its actions bar, so its bottom lags behind
  const rotate = useTransform(
    speedX,
    [-SPEED_MAX, SPEED_MAX],
    [-TILT_MAX, TILT_MAX],
  );
  const skewX = useTransform(
    speedX,
    [-SPEED_MAX, SPEED_MAX],
    [SKEW_MAX, -SKEW_MAX],
  );
  const stretch = useTransform(
    speedY,
    [-SPEED_MAX, SPEED_MAX],
    [STRETCH_MAX, -STRETCH_MAX],
  );
  const scaleX = useTransform(
    () =>
      1 +
      lift.get() * LIFT_SCALE -
      stretch.get() / 2 +
      squash.get() * (SQUASH_MAX / 2),
  );
  const scaleY = useTransform(
    () =>
      1 + lift.get() * LIFT_SCALE + stretch.get() - squash.get() * SQUASH_MAX,
  );

  useIsomorphicLayoutEffect(() => {
    if (!prefersMotion) return;

    // Motion renders styles on its next frame, but tldraw has already moved the
    // shape by then, which would flash the card in its new slot. Writing the
    // offset right away keeps both in the same paint
    const writeOffset = () => {
      if (!ref.current) return;
      const x = offsetX.get();
      const y = offsetY.get();
      ref.current.style.translate = x === 0 && y === 0 ? '' : `${x}px ${y}px`;
    };

    const glide = (offset: MotionValue<number>, distance: number) => {
      if (distance === 0) return;
      const velocity = offset.getVelocity();
      offset.jump(offset.get() - distance);
      animate(offset, 0, { ...GLIDE_SPRING, velocity });
    };

    const cleanups = [
      offsetX.on('change', writeOffset),
      offsetY.on('change', writeOffset),
      editor.sideEffects.registerAfterChangeHandler(
        'shape',
        (previous, next) => {
          if (next.id !== id) return;

          const gesture = cardGesture.get(editor);
          if (!gesture) return;

          const distanceX = next.x - previous.x;
          const distanceY = next.y - previous.y;
          const isSelected = editor.getSelectedShapeIds().includes(id);

          if (gesture === 'settle' || !isSelected) {
            glide(offsetX, distanceX);
            glide(offsetY, distanceY);
          } else if (gesture === 'drag') {
            travelX.set(travelX.get() + distanceX);
            travelY.set(travelY.get() + distanceY);
          }
        },
      ),
    ];

    return () => {
      for (const cleanup of cleanups) cleanup();
      offsetX.jump(0);
      offsetY.jump(0);
      if (ref.current) ref.current.style.translate = '';
    };
  }, [editor, id, prefersMotion, offsetX, offsetY, travelX, travelY]);

  useEffect(() => {
    if (!prefersMotion || !isDragged) return;

    squash.jump(0);
    animate(lift, 1, LIFT_SPRING);

    return () => {
      animate(lift, 0, LIFT_SPRING);
      animate(squash, [0, 1, -0.4, 0], {
        duration: 0.45,
        times: [0, 0.35, 0.7, 1],
      });
    };
  }, [isDragged, prefersMotion, lift, squash]);

  return {
    ref,
    isDragged,
    style: { originY: 0, scaleX, scaleY, rotate, skewX },
  };
};
