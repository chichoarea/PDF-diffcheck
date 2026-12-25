import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { askedFor, MOST_ITEMS, toWrite, type Plan } from '../core/ai/run';
import { SERVICES, serviceOf, type AiFailure, type Service } from '../core/ai/service';
import type { ChangeItem, HistoryText } from '../core/report';
import { loadModels, type AiSettings, type AiState } from './useAi';
import { useMessages } from './useMessages';

/** What was read of the names of the models, and of which service. */
type Models = { from: string } & ({ kind: 'loading' } | { kind: 'loaded'; names: string[] } | { kind: 'failed'; failure: AiFailure });

const nothing = () => null;

/**
 * Where its user has written what the changes are: by the tool itself as far
 * as it can, which needs nothing and sends nothing, and the rest, if they
 * like, by an AI service they fill in here. What is sent, and where to, is
 * said before anything is. It can be closed while the service is at work.
 */
export function AiDialog(props: {
  open: boolean;
  onClose: () => void;
  settings: AiSettings;
  onSettings: (settings: AiSettings) => void;
  /** The items the list shows, and whether it leaves some out. */
  listed: readonly ChangeItem[];
  narrowed: boolean;
  /** Pictures are sent: page by page. Of running text there are only words. */
  pictures: boolean;
  /** What the tool writes of an item by itself; none of running text, of which the AI writes everything. */
  draft: ((item: ChangeItem) => HistoryText | null) | null;
  /** Puts in what the tool writes. */
  onWrite: (texts: Plan['now']) => void;
  state: AiState;
  onStart: (service: Service, settings: AiSettings, plan: Plan) => void;
  onStop: () => void;
}) {
  const { open, onClose, settings, onSettings, listed, narrowed, pictures, draft, onWrite, state, onStart, onStop } = props;
  const t = useMessages();
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  /** A button was pressed with something missing: from then on it says what that button needs. */
  const [tried, setTried] = useState<'list' | 'start' | null>(null);
  const [again, setAgain] = useState(false);
  /** The AI is to write what the tool could, too. */
  const [all, setAll] = useState(false);
  /** So many the tool has just written. */
  const [wrote, setWrote] = useState(0);
  const [models, setModels] = useState<Models | null>(null);
  useEffect(() => {
    const dialog = dialogRef.current!;
    if (open && !dialog.open) {
      dialog.showModal();
      setWrote(0);
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const found = serviceOf(settings.url);
  const key = settings.key.trim();
  const model = settings.model.trim();
  const running = state.kind === 'running';
  // The button that was pressed is gone, and the focus of the keyboard with it:
  // it goes to the one beside it, which does no harm if Enter comes twice.
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (dialogRef.current!.open && document.activeElement === document.body) closeRef.current!.focus();
  }, [running]);
  const plan = useMemo(() => toWrite(open ? listed : [], { again, all, draft: draft ?? nothing }), [open, listed, again, all, draft]);
  const { now, ask, already, left } = plan;
  const rest = askedFor(plan);
  /** There is something for an AI to do, or it is at it. */
  const forAi = rest > 0 || running || draft === null;
  /** The tool's button is the one to press: there is something for it, and no service is filled in. */
  const first = now.size > 0 && (rest === 0 || settings.url.trim() === '');
  const change = (patch: Partial<AiSettings>) => onSettings({ ...settings, ...patch });
  // Those of another service are no use here.
  const known = models && found.ok && models.from === found.service.models ? models : null;

  const load = async () => {
    setTried(tried ?? 'list');
    if (!found.ok || key === '') return;
    const from = found.service.models;
    setModels({ from, kind: 'loading' });
    const read = await loadModels(found.service, key);
    setModels(read.ok ? { from, kind: 'loaded', names: read.names } : { from, kind: 'failed', failure: read });
  };
  const write = () => {
    if (now.size === 0) return;
    onWrite(now);
    setWrote(now.size);
  };
  const start = () => {
    setTried('start');
    if (!found.ok || key === '' || model === '' || ask.length === 0) return;
    write();
    onStart(found.service, { url: settings.url, key, model }, plan);
    setAgain(false);
    setAll(false);
  };
  const why = ({ reason, detail }: AiFailure) => (
    <>
      {t.ai.failures[reason]}
      {detail !== '' && <span className="ai-says">{t.ai.says(detail)}</span>}
    </>
  );
  // What was typed is looked at once it is left, and not while it is typed.
  const [leftUrl, setLeftUrl] = useState(false);
  const urlFault = !found.ok && (tried || (leftUrl && found.reason !== 'empty')) ? t.ai.faults[found.reason] : null;
  const keyFault = tried && key === '' ? t.ai.needsKey : null;
  const modelFault = tried === 'start' && model === '' && known?.kind !== 'loading' ? t.ai.needsModel : null;

  return (
    <dialog
      className="ai"
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      onClose={onClose}
      // The keys of the page (A, R, N…) are not for what is over it.
      onKeyDown={(event) => event.stopPropagation()}
      onKeyUp={(event) => event.stopPropagation()}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!running) start();
        }}
      >
        <h2 className="ai-title" id={`${id}-title`}>
          {t.ai.title}
        </h2>
        <p className="ai-lead">{t.ai.lead}</p>
        {already > 0 && !running && (
          <label className="ai-again">
            <input type="checkbox" checked={again} onChange={(event) => setAgain(event.target.checked)} />
            {t.ai.again(already)}
          </label>
        )}
        {draft && (
          <section className="ai-own" aria-labelledby={`${id}-own`}>
            <h3 id={`${id}-own`}>{t.ai.own.title}</h3>
            <p>{t.ai.own.what}</p>
            <div>
              {/* Until it has written them; then the button is gone, and the focus of the keyboard goes on to the one that closes. */}
              {now.size > 0 && !running && (
                <button
                  type="button"
                  className={first ? 'ai-go' : undefined}
                  onClick={() => {
                    write();
                    setAgain(false);
                    closeRef.current!.focus();
                  }}
                >
                  {t.ai.own.write(now.size, narrowed)}
                </button>
              )}
              <p role="status">{wrote > 0 ? t.ai.own.wrote(wrote) : now.size > 0 || all ? '' : already > 0 ? t.ai.own.done : t.ai.own.nothing}</p>
            </div>
          </section>
        )}
        {draft && (
          <h3 className="ai-rest" id={`${id}-rest`}>
            {t.ai.rest.title}
          </h3>
        )}
        {draft && !running && !all && rest === 0 && <p className="ai-lead">{t.ai.rest.nothing}</p>}
        {draft && !running && (now.size > 0 || all) && (
          <label className="ai-again">
            <input type="checkbox" checked={all} onChange={(event) => setAll(event.target.checked)} />
            {t.ai.rest.all}
          </label>
        )}
        {forAi && (
          <>
            <fieldset className="ai-fields" disabled={running}>
              <label htmlFor={`${id}-url`}>{t.ai.url}</label>
              <div>
                <input
                  id={`${id}-url`}
                  name="ai-url"
                  type="text"
                  inputMode="url"
                  autoComplete="on"
                  spellCheck={false}
                  list={`${id}-services`}
                  value={settings.url}
                  placeholder="https://"
                  aria-invalid={urlFault !== null}
                  aria-describedby={`${id}-url-note`}
                  onChange={(event) => {
                    setLeftUrl(false);
                    change({ url: event.target.value });
                  }}
                  onBlur={() => setLeftUrl(true)}
                />
                <datalist id={`${id}-services`}>
                  {SERVICES.map(({ name, url }) => (
                    <option key={url} value={url}>
                      {name}
                    </option>
                  ))}
                </datalist>
                <p className="ai-note" id={`${id}-url-note`} data-fault={urlFault !== null}>
                  {urlFault ?? t.ai.urlHint}
                </p>
              </div>
              <label htmlFor={`${id}-key`}>{t.ai.key}</label>
              <div>
                <input
                  id={`${id}-key`}
                  name="ai-key"
                  type="password"
                  autoComplete="current-password"
                  spellCheck={false}
                  value={settings.key}
                  aria-invalid={keyFault !== null}
                  aria-describedby={`${id}-key-note`}
                  onChange={(event) => change({ key: event.target.value })}
                />
                <p className="ai-note" id={`${id}-key-note`} data-fault={keyFault !== null}>
                  {keyFault ?? t.ai.keyHint}
                </p>
              </div>
              <label htmlFor={`${id}-model`}>{t.ai.model}</label>
              <div>
                <div className="ai-model">
                  <input
                    id={`${id}-model`}
                    name="ai-model"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    list={`${id}-models`}
                    value={settings.model}
                    aria-invalid={modelFault !== null}
                    aria-describedby={`${id}-model-note`}
                    onChange={(event) => change({ model: event.target.value })}
                  />
                  <datalist id={`${id}-models`}>
                    {known?.kind === 'loaded' && known.names.map((name) => <option key={name} value={name} />)}
                  </datalist>
                  <button type="button" onClick={() => void load()} disabled={known?.kind === 'loading'}>
                    {known?.kind === 'loading' ? t.ai.loading : t.ai.load}
                  </button>
                </div>
                <p className="ai-note" id={`${id}-model-note`} role="status" data-fault={modelFault !== null || known?.kind === 'failed'}>
                  {known?.kind === 'failed' ? (
                    <>
                      {t.ai.noModels}
                      <span className="ai-says">{why(known.failure)}</span>
                    </>
                  ) : (
                    (modelFault ?? (known?.kind === 'loaded' ? t.ai.loaded(known.names.length, pictures) : pictures ? t.ai.modelHint : ''))
                  )}
                </p>
              </div>
            </fieldset>
            <p className="ai-sends">{t.ai.sends(found.ok ? found.service.host : null, pictures)}</p>
          </>
        )}
        <div className="ai-state" role="status">
          {state.kind === 'running' ? (
            <>
              <progress max={state.total} value={state.done} aria-label={t.ai.title} />
              <p>{t.ai.progress(state.done, state.total)}</p>
            </>
          ) : (
            <>
              {state.kind === 'ended' && (
                <p className="ai-ended" data-fault={state.end.stopped !== null}>
                  {state.end.aborted ? t.ai.aborted(state.end.written) : t.ai.ended(state.end.written, state.end.unsure, state.end.failed)}
                  {state.end.stopped && <span className="ai-says">{why(state.end.stopped)}</span>}
                </p>
              )}
              {forAi && (rest > 0 || already === 0) && (
                <p>
                  {t.ai.scope(rest, now.size > 0 ? 'left' : already > 0 && !again ? 'rest' : narrowed ? 'shown' : 'all')}
                  {rest > ask.length && t.ai.once(ask.length)}
                </p>
              )}
              {left > 0 && <p>{t.ai.left(MOST_ITEMS, left)}</p>}
            </>
          )}
        </div>
        <div className="ai-buttons">
          <button type="button" ref={closeRef} onClick={onClose}>
            {t.ai.close}
          </button>
          {/* Two buttons, not one that changes: that one would be pressed as
              “stop” and, let go of, be the one that starts it again. */}
          {running ? (
            <button key="stop" type="button" className="ai-go" onClick={onStop}>
              {t.ai.stop}
            </button>
          ) : (
            forAi && (
              <button key="start" type="submit" className={first ? undefined : 'ai-go'} disabled={ask.length === 0}>
                {t.ai.start}
              </button>
            )
          )}
        </div>
      </form>
    </dialog>
  );
}
