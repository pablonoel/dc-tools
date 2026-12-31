import s from './controls.module.scss';
import { Export } from './export/export';
import { History } from './history';
import { Import } from './import/import';

/**
 * Editor-bound controls rendered through tldraw's `InFrontOfTheCanvas` slot:
 * the undo / redo history control and the import / export menus.
 */
export const Controls = () => {
  return (
    <div className={s.container}>
      <History />
      <Import />
      <Export />
    </div>
  );
};
