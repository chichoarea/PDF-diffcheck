// The AI service its user names: where it is asked, what is sent to it, and
// what its answers and its errors say. Nothing is sent from here (see
// public/ai.html, the one way out of the page).
//
// Two ways of asking are spoken: that of OpenAI, which nearly every service
// understands, and that of Anthropic. Both are plain JSON over one address,
// so there is no library: one for each would be megabytes for two requests.

/** Where a service is asked, and which of the two ways it is spoken to. */
export interface Service {
  kind: 'openai' | 'anthropic';
  /** As it is said to its user: that is where the pictures go. */
  host: string;
  /** All that the way out may talk to (see public/ai.html). */
  origin: string;
  ask: string;
  models: string;
}

/**
 * Services that let a web page ask them (looked up on 2026-12-25). Two that do
 * not are left out: api.moonshot.cn and open.bigmodel.cn.
 */
export const SERVICES: readonly { name: string; url: string }[] = [
  { name: 'Anthropic (Claude)', url: 'https://api.anthropic.com/v1' },
  { name: 'OpenAI', url: 'https://api.openai.com/v1' },
  { name: 'Google (Gemini)', url: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  { name: 'DeepSeek', url: 'https://api.deepseek.com/v1' },
  { name: 'Alibaba Cloud (Qwen)', url: 'https://dashscope.aliyuncs.com/compatible-mode/v1' },
  { name: 'SiliconFlow', url: 'https://api.siliconflow.cn/v1' },
  { name: 'Volcengine (Doubao)', url: 'https://ark.cn-beijing.volces.com/api/v3' },
];

/** What is wrong with an address: there is none, it is not one, or a key would go out in the clear. */
export type AddressFault = 'empty' | 'invalid' | 'insecure';

const LOCAL = /^(?:localhost|127\.0\.0\.1)$/;
const LOCAL_START = /^(?:localhost|127\.0\.0\.1)(?=[:/]|$)/i;
/** What people copy along with the address of a service. */
const ENDINGS = /\/(?:chat\/completions|completions|responses|messages|models)$/;

/**
 * The service at an address as its user has it: from the service's own pages,
 * with the end of one of its calls, without its beginning, or its host alone.
 */
export function serviceOf(written: string): { ok: true; service: Service } | { ok: false; reason: AddressFault } {
  const text = written.trim();
  if (text === '') return { ok: false, reason: 'empty' };
  const invalid = { ok: false, reason: 'invalid' } as const;
  if (/\s/.test(text)) return invalid;
  const full = /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `${LOCAL_START.test(text) ? 'http' : 'https'}://${text}`;
  let url: URL;
  try {
    url = new URL(full);
  } catch {
    return invalid;
  }
  const local = LOCAL.test(url.hostname);
  if (!['https:', 'http:'].includes(url.protocol) || url.username !== '' || url.password !== '') return invalid;
  // A key put in the wrong box is a host without a dot in it.
  if (!local && !url.hostname.includes('.')) return invalid;
  if (url.protocol === 'http:' && !local) return { ok: false, reason: 'insecure' };

  const path = url.pathname.replace(/\/+$/, '');
  const anthropic = url.hostname === 'api.anthropic.com' || /\/messages$|\/anthropic(?:\/|$)/.test(path);
  let base = path.replace(ENDINGS, '');
  if (anthropic) {
    if (!/\/v\d+$/.test(base)) base += '/v1';
  } else if (base === '') {
    const known = SERVICES.find((service) => new URL(service.url).host === url.host);
    base = known ? new URL(known.url).pathname : '/v1';
  }
  const at = url.origin + base;
  return {
    ok: true,
    service: {
      kind: anthropic ? 'anthropic' : 'openai',
      host: url.host,
      origin: url.origin,
      ask: `${at}/${anthropic ? 'messages' : 'chat/completions'}`,
      models: `${at}/models`,
    },
  };
}

/** One request, for the way out to send as it is. */
export interface AiRequest {
  url: string;
  method: 'POST' | 'GET';
  headers: Record<string, string>;
  body: string | null;
}

/** A piece of a question: words, or a picture (a PNG, in base64). */
export type Part = { text: string } | { png: string };

const ANTHROPIC_VERSION = '2026-10-21';
/** Thinking counts in it, so it is far more than the answer takes. Only Anthropic asks for it. */
const MOST_TOKENS = 16000;

const keyHeaders = (service: Service, key: string): Record<string, string> =>
  service.kind === 'anthropic'
    ? {
        'x-api-key': key,
        'anthropic-version': ANTHROPIC_VERSION,
        // Anthropic's own name for: the key is that of whoever sits at this page.
        'anthropic-dangerous-direct-browser-access': 'true',
      }
    : { authorization: `Bearer ${key}` };

/** Asks a model: `system`, what it is to do; `parts`, what with. */
export function askRequest(service: Service, key: string, model: string, system: string, parts: readonly Part[]): AiRequest {
  const body =
    service.kind === 'anthropic'
      ? {
          model,
          max_tokens: MOST_TOKENS,
          system,
          messages: [
            {
              role: 'user',
              content: parts.map((part) =>
                'png' in part
                  ? { type: 'image', source: { type: 'base64', media_type: 'image/png', data: part.png } }
                  : { type: 'text', text: part.text },
              ),
            },
          ],
        }
      : {
          model,
          messages: [
            { role: 'system', content: system },
            {
              role: 'user',
              content: parts.map((part) =>
                'png' in part
                  ? { type: 'image_url', image_url: { url: `data:image/png;base64,${part.png}` } }
                  : { type: 'text', text: part.text },
              ),
            },
          ],
        };
  return {
    url: service.ask,
    method: 'POST',
    headers: { 'content-type': 'application/json', ...keyHeaders(service, key) },
    body: JSON.stringify(body),
  };
}

/** Asks for the names of the models there are. */
export const modelsRequest = (service: Service, key: string): AiRequest => ({
  // Anthropic gives twenty at a time unless told otherwise.
  url: service.kind === 'anthropic' ? `${service.models}?limit=1000` : service.models,
  method: 'GET',
  headers: keyHeaders(service, key),
  body: null,
});

/**
 * Why there is no answer, by what its user can do about it: the key is wrong;
 * there is no money or quota left; no such address or model; it could not be
 * reached, or does not let a web page ask it; it is busy; it took too long; it
 * would not answer; its answer was cut off; anything else.
 */
export type FailReason = 'key' | 'credit' | 'missing' | 'network' | 'busy' | 'timeout' | 'refused' | 'cut' | 'other';
/** …and what the service itself says of it; '' for nothing. */
export interface AiFailure {
  reason: FailReason;
  detail: string;
}

/** What came back, as it came. */
export interface RawReply {
  status: number;
  body: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** The longest that a service's own words are shown. */
const MOST_DETAIL = 300;

/** What a service says of an error, wherever it says it; some write the key into it. */
function detailOf(body: string, key: string): string {
  const data = parsed(body);
  const said = (value: unknown): string | null =>
    typeof value === 'string' ? value : isObject(value) ? (said(value.message) ?? said(value.error) ?? said(value.detail)) : null;
  // Gemini puts its error in a list of one.
  const words = data === undefined ? (/^\s*</.test(body) ? '' : body) : (said(Array.isArray(data) ? data[0] : data) ?? '');
  const line = (key === '' ? words : words.replaceAll(key, '…')).replace(/\s+/g, ' ').trim();
  return line.length > MOST_DETAIL ? `${line.slice(0, MOST_DETAIL)}…` : line;
}

function failureOf({ status, body }: RawReply, key: string): AiFailure {
  const detail = detailOf(body, key);
  // Services say that there is no money left under four different numbers.
  const noCredit = status === 402 || (status < 500 && /quota|credit balance|insufficient.{0,12}balance|billing|余额|欠费/i.test(detail));
  const reason: FailReason = noCredit
    ? 'credit'
    : status === 401 || status === 403
      ? 'key'
      : status === 404
        ? 'missing'
        : status === 429 || status >= 500
          ? 'busy'
          : status === 408
            ? 'timeout'
            : 'other';
  return { reason, detail };
}

const isFine = (status: number) => status >= 200 && status < 300;

/** What the model wrote, or why there is nothing. */
export function readReply(service: Service, raw: RawReply, key: string): { ok: true; text: string } | ({ ok: false } & AiFailure) {
  if (!isFine(raw.status)) return { ok: false, ...failureOf(raw, key) };
  const data = parsed(raw.body);
  // No JSON where a service answers with nothing else: something else is at that address.
  if (!isObject(data)) return { ok: false, reason: 'missing', detail: '' };
  const textOf = (content: unknown): string =>
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map((block) => (isObject(block) && block.type === 'text' && typeof block.text === 'string' ? block.text : '')).join('')
        : '';
  const choice = Array.isArray(data.choices) && isObject(data.choices[0]) ? data.choices[0] : {};
  const message = isObject(choice.message) ? choice.message : {};
  const [text, ended, refusal] =
    service.kind === 'anthropic' ? [textOf(data.content), data.stop_reason, null] : [textOf(message.content), choice.finish_reason, message.refusal];
  if (ended === 'refusal' || ended === 'content_filter' || (typeof refusal === 'string' && refusal !== '')) {
    return { ok: false, reason: 'refused', detail: typeof refusal === 'string' ? refusal.slice(0, MOST_DETAIL) : '' };
  }
  if (text.trim() !== '') return { ok: true, text };
  if (ended === 'max_tokens' || ended === 'length') return { ok: false, reason: 'cut', detail: '' };
  // Some answer with an error under the number of a success.
  return { ok: false, reason: 'other', detail: detailOf(raw.body, key) };
}

/** The names of the models, in order, or why there are none. */
export function readModels(raw: RawReply, key: string): { ok: true; names: string[] } | ({ ok: false } & AiFailure) {
  if (!isFine(raw.status)) return { ok: false, ...failureOf(raw, key) };
  const data = parsed(raw.body);
  if (data === undefined) return { ok: false, reason: 'missing', detail: '' };
  const list = isObject(data) && Array.isArray(data.data) ? data.data : [];
  const names = [...new Set(list.map((one) => (isObject(one) && typeof one.id === 'string' ? one.id : '')).filter((name) => name !== ''))].sort();
  return names.length > 0 ? { ok: true, names } : { ok: false, reason: 'other', detail: detailOf(raw.body, key) };
}
