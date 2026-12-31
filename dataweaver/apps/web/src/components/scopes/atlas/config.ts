import {
  BREAKPOINT_LAPTOP,
  BREAKPOINT_TABLET,
  EASE_OUT,
} from '@package/tokens/ts';
import { cubicBezier } from 'motion';
import type { TLCameraMoveOptions, TLComponents, TLUiOverrides } from 'tldraw';
import { ContextMenu } from './components/context_menu';
import { Grid } from './components/grid';
import { InFrontOfTheCanvas } from './components/in_front_of_canvas';
import { OnTheCanvas } from './components/on_the_canvas';
import { AtlasSelectionForegroundOverlayUtil } from './overlays/selection_foreground';
import { ShapeCardUtil } from './shapes/card';
/**
 * Component overrides for tldraw - this allows us to inject our own React
 * components into the editor's UI via given 'slots'.
 */
export const ATLAS_COMPONENTS = {
  ContextMenu,

  // Rendered through the canvas `Background` slot (not the `Grid` slot) so the
  // dot grid shows without enabling grid mode
  Background: Grid,
  InFrontOfTheCanvas,
  OnTheCanvas,
} as const satisfies TLComponents;

/**
 * List of actions we don't want to support. These are included natively via
 * tldraw's actions registry so this deletes them so that they're not supported
 * both via the UI and keyboard shortcuts.
 */
const DISABLED_ACTION_IDS = [
  // Flatten (Shift+F) + Toggle-lock (Shift+L) — the only two with shortcuts
  'flatten-to-image',
  'toggle-lock',

  // Flip selection (Shift+H / Shift+V)
  'flip-horizontal',
  'flip-vertical',

  // Export as… (also lives in our own toolbar UI)
  'export-as-svg',
  'export-as-png',
  'download-original',

  // Copy as…
  'copy-as-svg',
  'copy-as-png',
  'copy-as-json',

  // Move to page (Atlas is single-page)
  'move-to-new-page',

  // Zoom — the canvas is fixed at 100%
  'zoom-in',
  'zoom-in-on-cursor',
  'zoom-out',
  'zoom-out-on-cursor',
  'zoom-to-100',
  'zoom-to-fit',
  'zoom-to-selection',
  'select-zoom-tool',
  'back-to-content',
] as const;

/**
 * List of tools we don't want to support.
 */
const DISABLED_TOOL_IDS = ['frame'] as const;

/** UI behaviour overrides for tldraw. */
export const ATLAS_OVERRIDES: TLUiOverrides = {
  actions(_editor, actions) {
    for (const id of DISABLED_ACTION_IDS) delete actions[id];
    return actions;
  },
  tools(_editor, tools) {
    for (const id of DISABLED_TOOL_IDS) delete tools[id];
    return tools;
  },
};

/** The shapes that Atlas supports. */
export const ATLAS_SHAPES = [ShapeCardUtil] as const;

/** Overlay utils for tldraw. */
export const ATLAS_OVERLAYS = [AtlasSelectionForegroundOverlayUtil] as const;

export {
  CARD_SIZE_MIN,
  CARD_VARIANT_SIZE_DEFAULT,
} from '~/components/elements/card/config';
export { GRID_SIZE } from '~/functions/snap_to_grid';

/**
 * Row gutter and side margins at each breakpoint, in px. From tablet up the
 * right margin also clears the floating tools; on mobile that would cost too
 * much width, and scrolling moves a card out from under them anyway.
 */
export const CARD_GRID = {
  laptop: {
    breakpoint: BREAKPOINT_LAPTOP,
    gutter: 40,
    marginLeft: 24,
    marginRight: 92,
  },
  tablet: {
    breakpoint: BREAKPOINT_TABLET,
    gutter: 40,
    marginLeft: 24,
    marginRight: 92,
  },
  mobile: { gutter: 32, marginLeft: 16, marginRight: 16 },
} as const;

/** Space kept clear above content for the controls and a card's actions bar. */
export const SCROLL_INSET_TOP = 128;

/** Space kept clear below content for the prompt. */
export const SCROLL_INSET_BOTTOM = 220;

/** Animation used when scrolling to reveal a card. */
export const KEEP_IN_VIEW_ANIMATION: TLCameraMoveOptions['animation'] = {
  duration: 500,
  easing: cubicBezier(...EASE_OUT),
} as const;
