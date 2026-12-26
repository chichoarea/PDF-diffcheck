import { useMessages } from './useMessages';

interface Props {
  /** The two files go together. */
  together: boolean;
  onTogether: (together: boolean) => void;
}

/**
 * Flowing text side by side: scrolled in one file, the other goes along to
 * the same text. Off, each is scrolled on its own: to look something up
 * elsewhere in one of them while the other stays.
 */
export function TogetherSwitch({ together, onTogether }: Props) {
  const t = useMessages();
  return (
    <label className="together-switch" title={t.view.togetherHint}>
      <input
        type="checkbox"
        checked={together}
        onChange={(event) => {
          onTogether(event.target.checked);
          // The keys are for the pages again (Space would press it).
          event.target.blur();
        }}
      />
      {t.view.together}
    </label>
  );
}
