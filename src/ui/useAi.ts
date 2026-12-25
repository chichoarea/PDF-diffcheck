import { useCallback, useEffect, useRef, useState } from 'react';
import { INSTRUCTIONS, askAbout, type Subject } from '../core/ai/prompt';
import { askedFor, runAi, type AiEnd, type Plan, type Reply } from '../core/ai/run';
import { askRequest, modelsRequest, readModels, readReply, type Service } from '../core/ai/service';
import type { ChangeItem, HistoryText } from '../core/report';
import { openWayOut } from './wayOut';

/** What its user fills in. Kept in the memory of this page and nowhere else. */
export interface AiSettings {
  url: string;
  key: string;
  model: string;
}
export const NO_SETTINGS: AiSettings = { url: '', key: '', model: '' };

export type AiState =
  | { kind: 'idle' }
  | { kind: 'running'; done: number; total: number }
  | { kind: 'ended'; end: AiEnd };

/** One question, or the names of the models, through a way out of its own. */
export async function loadModels(service: Service, key: string): Promise<ReturnType<typeof readModels>> {
  const out = openWayOut(service.origin);
  try {
    const sent = await out.send(modelsRequest(service, key));
    return sent.ok ? readModels(sent.reply, key) : { ok: false, reason: sent.reason, detail: '' };
  } finally {
    out.close();
  }
}

/** Has an AI service write what the changes are, as many as are asked for, while the page goes on being worked with. */
export function useAi(options: {
  numberOf: (item: ChangeItem) => number;
  subjectOf: (item: ChangeItem, no: number) => Promise<Subject>;
  /** What to write in where the drawing has no words. */
  language: string;
  onWritten: (texts: ReadonlyMap<string, HistoryText>, asked: readonly ChangeItem[]) => void;
}) {
  const [state, setState] = useState<AiState>({ kind: 'idle' });
  const latest = useRef(options);
  latest.current = options;
  const running = useRef<AbortController | null>(null);
  // Gone from the page, nobody is there to read it: no more is asked, or paid for.
  useEffect(() => () => running.current?.abort(), []);

  const start = useCallback((service: Service, { key, model }: AiSettings, { ask: items, same }: Pick<Plan, 'ask' | 'same'>) => {
    if (running.current || items.length === 0) return;
    const total = askedFor({ ask: items, same });
    const asked = [...items, ...[...same.values()].flat()];
    const controller = new AbortController();
    const { signal } = controller;
    running.current = controller;
    const out = openWayOut(service.origin);
    // What is on its way when it is stopped comes back as not reached, and is let be.
    signal.addEventListener('abort', () => out.close());
    setState({ kind: 'running', done: 0, total });
    const ask = async (subjects: Subject[]): Promise<Reply> => {
      const sent = await out.send(askRequest(service, key, model, INSTRUCTIONS, askAbout(subjects, latest.current.language)));
      return sent.ok ? readReply(service, sent.reply, key) : { ok: false, reason: sent.reason, detail: '' };
    };
    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        signal.addEventListener('abort', () => (clearTimeout(timer), resolve()));
      });
    void runAi({
      items,
      same,
      numberOf: (item) => latest.current.numberOf(item),
      subjectOf: (item, no) => latest.current.subjectOf(item, no),
      ask,
      wait,
      signal,
      onWritten: (texts) => latest.current.onWritten(texts, asked),
      onProgress: (done) => {
        if (!signal.aborted) setState({ kind: 'running', done, total });
      },
    })
      .catch((error: unknown): AiEnd => {
        // A picture that could not be drawn: nothing the service said.
        console.error(error);
        return { written: 0, unsure: 0, failed: total, stopped: { reason: 'other', detail: '' }, aborted: false };
      })
      .then((end) => {
        out.close();
        running.current = null;
        setState({ kind: 'ended', end });
      });
  }, []);
  const stop = useCallback(() => running.current?.abort(), []);
  return { state, start, stop };
}
