import { usePalette } from './palette';
import { useMessages } from './useMessages';

/**
 * Colours for eyes that are weak in red and green. It stands by the kinds,
 * each with its colour: where they cannot be told apart is where it is
 * looked for. A box to tick, as the buttons beside it narrow the list.
 */
export function PaletteSwitch() {
  const t = useMessages();
  const { palette, onPalette } = usePalette();
  return (
    <label className="palette-switch" title={t.list.supportHint}>
      <input
        type="checkbox"
        checked={palette === 'support'}
        onChange={(event) => {
          onPalette(event.target.checked ? 'support' : 'usual');
          // The keys are for the pages again (Space would press it).
          event.target.blur();
        }}
      />
      {t.list.support}
    </label>
  );
}
