import { useMessages } from './useMessages';

interface Props {
  /** The pages are shown in their own colours. */
  coloured: boolean;
  onColoured: (coloured: boolean) => void;
}

/**
 * The pages are shown in grey, so that the only colours on them are those of
 * the marks (see core/grey.ts). This shows them in their own, and back. It
 * says what it does, not what is: it is only there on a page that has colours.
 */
export function ColourSwitch({ coloured, onColoured }: Props) {
  const t = useMessages();
  return (
    <button type="button" className="colour-switch" title={t.view.greyHint} onClick={() => onColoured(!coloured)}>
      {coloured ? t.view.inGrey : t.view.inColour}
    </button>
  );
}
