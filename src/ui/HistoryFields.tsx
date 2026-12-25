import type { HistoryText } from '../core/report';
import { isComposing } from './keys';
import { useMessages } from './useMessages';

const FIELDS = ['what', 'before', 'after'] as const satisfies readonly (keyof HistoryText)[];

/**
 * Under the two pictures of an item: what is written of it for the change
 * history, to be read against them and put right. 変更前 is under the old
 * one, 変更後 under the new one.
 */
export function HistoryFields({ history, onWrite }: { history: HistoryText | undefined; onWrite: (patch: Partial<Omit<HistoryText, 'by'>>) => void }) {
  const t = useMessages();
  return (
    <div className="told">
      {FIELDS.map((field) => (
        <label key={field} className="told-field" data-field={field}>
          <span>{t.ai.fields[field]}</span>
          <input
            type="text"
            value={history?.[field] ?? ''}
            title={history?.[field] || undefined}
            onChange={(event) => onWrite({ [field]: event.target.value })}
            onKeyDown={(event) => {
              if (isComposing(event)) return;
              if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
            }}
          />
          {field === 'what' && history && (
            <span className="told-by" data-by={history.by} title={t.ai.byHint}>
              {t.ai.by[history.by]}
            </span>
          )}
        </label>
      ))}
    </div>
  );
}
