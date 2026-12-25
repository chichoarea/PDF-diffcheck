import { describe, expect, it } from 'vitest';
import { SERVICES, askRequest, modelsRequest, readModels, readReply, serviceOf, type Service } from './service';

const service = (url: string): Service => {
  const found = serviceOf(url);
  if (!found.ok) throw new Error(`${url}: ${found.reason}`);
  return found.service;
};

describe('serviceOf', () => {
  it('takes the address as the services write it', () => {
    expect(service('https://api.openai.com/v1')).toEqual({
      kind: 'openai',
      host: 'api.openai.com',
      origin: 'https://api.openai.com',
      ask: 'https://api.openai.com/v1/chat/completions',
      models: 'https://api.openai.com/v1/models',
    });
    expect(service('https://api.anthropic.com')).toEqual({
      kind: 'anthropic',
      host: 'api.anthropic.com',
      origin: 'https://api.anthropic.com',
      ask: 'https://api.anthropic.com/v1/messages',
      models: 'https://api.anthropic.com/v1/models',
    });
  });

  it('takes it with too much at its end, or too little', () => {
    const ask = 'https://api.openai.com/v1/chat/completions';
    for (const url of [
      'https://api.openai.com/v1/chat/completions',
      'https://api.openai.com/v1/chat/completions/',
      ' https://api.openai.com/v1/ ',
      'https://api.openai.com/v1/models',
      'https://api.openai.com',
      'api.openai.com',
      'api.openai.com/v1',
      'https://api.openai.com/v1?key=x#y',
    ]) {
      expect(service(url).ask, url).toBe(ask);
    }
    expect(service('https://api.anthropic.com/v1/messages').ask).toBe('https://api.anthropic.com/v1/messages');
    expect(service('api.anthropic.com/v1').ask).toBe('https://api.anthropic.com/v1/messages');
  });

  it('knows where a service it lists has its address, from the name of its host alone', () => {
    expect(service('openrouter.ai').ask).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(service('https://generativelanguage.googleapis.com').ask).toBe(
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    );
  });

  it('leaves the path of any other service as it is', () => {
    expect(service('https://ark.cn-beijing.volces.com/api/v3').ask).toBe(
      'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
    );
    expect(service('https://ai.example.co.jp/gateway/openai').ask).toBe(
      'https://ai.example.co.jp/gateway/openai/chat/completions',
    );
    // Nothing but a host: they nearly all have it under /v1.
    expect(service('https://ai.example.co.jp').ask).toBe('https://ai.example.co.jp/v1/chat/completions');
  });

  it('speaks as Anthropic does to whoever says so in the address', () => {
    expect(service('https://ai.example.co.jp/v1/messages')).toMatchObject({
      kind: 'anthropic',
      ask: 'https://ai.example.co.jp/v1/messages',
    });
    expect(service('https://api.deepseek.com/anthropic')).toMatchObject({
      kind: 'anthropic',
      ask: 'https://api.deepseek.com/anthropic/v1/messages',
    });
  });

  it('sends no key in the clear, but to this computer', () => {
    expect(serviceOf('http://ai.example.co.jp/v1')).toEqual({ ok: false, reason: 'insecure' });
    expect(serviceOf('http://192.168.0.10:11434/v1')).toEqual({ ok: false, reason: 'insecure' });
    expect(service('http://localhost:11434').ask).toBe('http://localhost:11434/v1/chat/completions');
    expect(service('localhost:1234/v1').ask).toBe('http://localhost:1234/v1/chat/completions');
    expect(service('http://127.0.0.1:8080/v1').ask).toBe('http://127.0.0.1:8080/v1/chat/completions');
  });

  it('says what is no address', () => {
    expect(serviceOf('')).toEqual({ ok: false, reason: 'empty' });
    expect(serviceOf('   ')).toEqual({ ok: false, reason: 'empty' });
    for (const url of ['sk-abcdef0123', 'ftp://example.com', 'javascript:alert(1)', 'https://', 'https://user:pass@example.com/v1', 'あ い']) {
      expect(serviceOf(url), url).toEqual({ ok: false, reason: 'invalid' });
    }
  });

  it('knows every service it lists', () => {
    for (const { url } of SERVICES) expect(serviceOf(url).ok, url).toBe(true);
  });
});

const parts = [{ text: 'Change 1' }, { png: 'QUJD' }, { text: 'Change 2' }];

describe('askRequest', () => {
  it('asks the way OpenAI does', () => {
    const request = askRequest(service('https://api.openai.com/v1'), 'KEY', 'some-model', 'Do this.', parts);
    expect(request.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(request.method).toBe('POST');
    expect(request.headers).toEqual({ 'content-type': 'application/json', authorization: 'Bearer KEY' });
    expect(JSON.parse(request.body!)).toEqual({
      model: 'some-model',
      messages: [
        { role: 'system', content: 'Do this.' },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Change 1' },
            { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } },
            { type: 'text', text: 'Change 2' },
          ],
        },
      ],
    });
  });

  it('asks the way Anthropic does', () => {
    const request = askRequest(service('api.anthropic.com'), 'KEY', 'claude-opus-5-6', 'Do this.', parts);
    expect(request.url).toBe('https://api.anthropic.com/v1/messages');
    expect(request.headers).toEqual({
      'content-type': 'application/json',
      'x-api-key': 'KEY',
      'anthropic-version': '2026-10-21',
      'anthropic-dangerous-direct-browser-access': 'true',
    });
    expect(JSON.parse(request.body!)).toEqual({
      model: 'claude-opus-5-6',
      max_tokens: 16000,
      system: 'Do this.',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Change 1' },
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'QUJD' } },
            { type: 'text', text: 'Change 2' },
          ],
        },
      ],
    });
  });

  it('keeps the key out of the address and of what is sent', () => {
    for (const url of ['https://api.openai.com/v1', 'https://api.anthropic.com']) {
      const request = askRequest(service(url), 'SECRET', 'm', 's', parts);
      expect(request.url + request.body).not.toContain('SECRET');
    }
  });
});

describe('modelsRequest', () => {
  it('asks for the names of the models', () => {
    expect(modelsRequest(service('https://api.openai.com/v1'), 'KEY')).toEqual({
      url: 'https://api.openai.com/v1/models',
      method: 'GET',
      headers: { authorization: 'Bearer KEY' },
      body: null,
    });
    expect(modelsRequest(service('api.anthropic.com'), 'KEY').url).toBe('https://api.anthropic.com/v1/models?limit=1000');
  });

  it('reads them', () => {
    expect(readModels({ status: 200, body: '{"data":[{"id":"b"},{"id":"a"},{"name":"x"},{"id":"b"}]}' }, 'KEY')).toEqual({
      ok: true,
      names: ['a', 'b'],
    });
    expect(readModels({ status: 200, body: '{"data":[]}' }, 'KEY')).toMatchObject({ ok: false, reason: 'other' });
    expect(readModels({ status: 200, body: '<html>' }, 'KEY')).toMatchObject({ ok: false, reason: 'missing' });
    expect(readModels({ status: 401, body: '{"error":{"message":"no"}}' }, 'KEY')).toEqual({
      ok: false,
      reason: 'key',
      detail: 'no',
    });
  });
});

describe('readReply', () => {
  const openai = service('https://api.openai.com/v1');
  const anthropic = service('api.anthropic.com');
  const read = (who: Service, status: number, body: unknown) =>
    readReply(who, { status, body: typeof body === 'string' ? body : JSON.stringify(body) }, 'KEY-123');

  it('reads what the model wrote', () => {
    expect(read(openai, 200, { choices: [{ message: { content: 'hello' }, finish_reason: 'stop' }] })).toEqual({
      ok: true,
      text: 'hello',
    });
    expect(read(openai, 200, { choices: [{ message: { content: [{ type: 'text', text: 'he' }, { type: 'text', text: 'llo' }] } }] })).toEqual({
      ok: true,
      text: 'hello',
    });
    expect(
      read(anthropic, 200, { content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'hello' }], stop_reason: 'end_turn' }),
    ).toEqual({ ok: true, text: 'hello' });
  });

  it('says why there is nothing to read', () => {
    expect(read(anthropic, 200, { content: [], stop_reason: 'refusal' })).toMatchObject({ ok: false, reason: 'refused' });
    expect(read(openai, 200, { choices: [{ message: { content: null, refusal: 'I cannot' } }] })).toEqual({
      ok: false,
      reason: 'refused',
      detail: 'I cannot',
    });
    expect(read(openai, 200, { choices: [{ message: { content: '' }, finish_reason: 'content_filter' }] })).toMatchObject({ reason: 'refused' });
    expect(read(anthropic, 200, { content: [], stop_reason: 'max_tokens' })).toMatchObject({ ok: false, reason: 'cut' });
    expect(read(openai, 200, { choices: [] })).toMatchObject({ ok: false, reason: 'other' });
    // A page of a web site: the address is of something else.
    expect(read(openai, 200, '<!doctype html>')).toMatchObject({ ok: false, reason: 'missing' });
  });

  it('tells apart what its reader has to do about it', () => {
    const error = (message: string) => ({ error: { message } });
    expect(read(openai, 401, error('bad key'))).toEqual({ ok: false, reason: 'key', detail: 'bad key' });
    expect(read(openai, 403, error('no'))).toMatchObject({ reason: 'key' });
    expect(read(openai, 402, error('pay'))).toMatchObject({ reason: 'credit' });
    expect(read(openai, 404, error('no such model'))).toMatchObject({ reason: 'missing' });
    expect(read(openai, 429, error('Rate limit reached'))).toMatchObject({ reason: 'busy' });
    expect(read(openai, 429, error('You exceeded your current quota'))).toMatchObject({ reason: 'credit' });
    expect(read(anthropic, 400, error('Your credit balance is too low to access the API'))).toMatchObject({ reason: 'credit' });
    expect(read(anthropic, 529, error('Overloaded'))).toMatchObject({ reason: 'busy' });
    expect(read(openai, 503, 'Service Unavailable')).toEqual({ ok: false, reason: 'busy', detail: 'Service Unavailable' });
    expect(read(openai, 400, error('image input is not supported'))).toEqual({
      ok: false,
      reason: 'other',
      detail: 'image input is not supported',
    });
  });

  it('gives what the service says short, and never with the key in it', () => {
    const { detail } = read(openai, 401, { error: { message: `Incorrect key KEY-123 ${'x'.repeat(900)}` } }) as { detail: string };
    expect(detail).not.toContain('KEY-123');
    expect(detail.length).toBeLessThanOrEqual(301);
    expect(read(openai, 500, { detail: 'at the top' })).toMatchObject({ detail: 'at the top' });
    expect(read(openai, 500, { error: 'a text' })).toMatchObject({ detail: 'a text' });
    expect(read(openai, 500, '<html><body>x</body></html>')).toMatchObject({ detail: '' });
  });
});
