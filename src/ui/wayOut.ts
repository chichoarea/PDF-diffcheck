import type { AiRequest, RawReply } from '../core/ai/service';

/** How long a question may take: a model that thinks about four pictures takes a minute or two. */
const ANSWER_WITHIN = 180_000;
/** …and the page to come up, which is a few lines from the same server. */
const OPEN_WITHIN = 15_000;

/** What came back; null: the service could not be reached, or did not answer in time. */
export type Sent = { ok: true; reply: RawReply } | { ok: false; reason: 'network' | 'timeout' };

export interface WayOut {
  send: (request: AiRequest) => Promise<Sent>;
  /** Whatever is on its way is given up. */
  close: () => void;
}

/**
 * Opens the way out to one service (`origin`): public/ai.html in a frame
 * nobody sees. The page itself may talk to nothing. The frame has no rights
 * but to run its script: it is of no origin, so it can read nothing of the
 * page, and all it is given is what goes out.
 */
export function openWayOut(origin: string): WayOut {
  const frame = document.createElement('iframe');
  frame.sandbox.add('allow-scripts');
  frame.hidden = true;
  frame.title = 'AI';
  // For a service on this computer or in the office: the browser asks its user
  // before a page from the web may speak to one, and a frame has to be let ask.
  frame.allow = 'local-network; loopback-network';
  const { port1: port, port2: theirs } = new MessageChannel();
  const waiting = new Map<number, (reply: RawReply | null) => void>();
  let next = 1;

  const ready = new Promise<boolean>((resolve) => {
    const late = setTimeout(() => resolve(false), OPEN_WITHIN);
    const onReady = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.data !== 'ready') return;
      window.removeEventListener('message', onReady);
      clearTimeout(late);
      // Being of no origin, it cannot be named by one: it is our own frame all the same.
      frame.contentWindow!.postMessage({ origin }, '*', [theirs]);
      resolve(true);
    };
    window.addEventListener('message', onReady);
  });
  port.onmessage = ({ data }: MessageEvent<{ id: number } & RawReply>) => {
    waiting.get(data.id)?.({ status: data.status, body: data.body });
  };
  frame.src = new URL('ai.html', document.baseURI).href;
  document.body.append(frame);

  return {
    async send(request) {
      if (!(await ready)) return { ok: false, reason: 'network' };
      const id = next++;
      return new Promise<Sent>((resolve) => {
        const end = (sent: Sent) => {
          clearTimeout(late);
          waiting.delete(id);
          resolve(sent);
        };
        const late = setTimeout(() => {
          port.postMessage({ id });
          end({ ok: false, reason: 'timeout' });
        }, ANSWER_WITHIN);
        waiting.set(id, (reply) => end(reply && reply.status > 0 ? { ok: true, reply } : { ok: false, reason: 'network' }));
        port.postMessage({ id, ...request });
      });
    },
    close() {
      for (const give of [...waiting.values()]) give(null);
      port.close();
      frame.remove();
    },
  };
}
