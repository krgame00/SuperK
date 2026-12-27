import {webcrypto} from 'node:crypto';
// @vitest-environment node
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, it, expect, vi } from 'vitest';

const read = (name: string) => readFileSync(`chrome-extension/${name}`, 'utf8');
function setup(options: {
  direct?: boolean;
  failImage?: boolean;
  failServer?: boolean;
  serverTranslateFails?: boolean;
  serverTranslateUnreachable?: boolean;
  serverTranslateTimeout?: boolean;
  modelPreference?: string;
  directResponses?: Array<{ status?: number; data?: any }>;
} = {}) {
  let click: (info: unknown, tab: unknown) => Promise<void>;
  const sendMessage = vi.fn().mockResolvedValue({});
  let directCallCount = 0;
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("/api/translation-review")) return Response.json({reviews:JSON.parse(String(init?.body)).items.map((item:any)=>({id:item.id,status:"ok"}))});
    if (url === 'https://manga.test/page.png') return new Response(new Uint8Array([0, 127, 255]), {
      status: options.failImage ? 403 : 200, headers: { 'Content-Type': 'image/png' },
    });
    if (url.includes('/api/extension/settings')) {
      if (options.failServer) return Response.json({ error: 'Missing server key' }, { status: 500 });
      return Response.json({
        geminiApiKey: 'test-key',
        modelHierarchy: [],
        allowPreviewModels: false,
        cleanMode: 'solid',
        textStyle: { fontFamily: 'Itim, sans-serif', fontSizeMultiplier: 1.0, textColor: '#000000', textOutline: '#FFFFFF' },
      });
    }
    if (url === 'https://generativelanguage.googleapis.com/v1beta/models') {
      return Response.json({
        models: [
          { name: 'models/gemini-dynamic-test', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-3-flash', supportedGenerationMethods: ['generateContent'] },
        ],
      });
    }
    if (url === 'http://127.0.0.1:3000/api/translate') {
      if (options.serverTranslateTimeout) {
        const error = new Error('The operation timed out');
        error.name = 'TimeoutError';
        throw error;
      }
      if (options.serverTranslateUnreachable) {
        throw new TypeError('Failed to fetch');
      }
      if (options.failServer) {
        return Response.json({ error: 'Missing server key' }, { status: 500 });
      }
      if (options.serverTranslateFails) {
        return Response.json({ error: 'Shared router unavailable' }, { status: 503 });
      }
      const text = JSON.stringify({ bubbles: [{ t: 'สวัสดี', original_text:'Hello', box: [10, 20, 100, 200] }] });
      return Response.json({ text });
    }
    if ((url as string).includes(':generateContent')) {
      if (options.directResponses && options.directResponses.length > directCallCount) {
        const item = options.directResponses[directCallCount++];
        return Response.json(item.data ?? {}, { status: item.status ?? 200 });
      }
      const text = JSON.stringify({ bubbles: [{ t: 'สวัสดี', original_text:'Hello', box: [10, 20, 100, 200] }] });
      return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
    }
    if (options.failServer) return Response.json({ error: 'Missing server key' }, { status: 500 });

    const text = JSON.stringify({ bubbles: [{ t: 'สวัสดี', original_text:'Hello', box: [10, 20, 100, 200] }] });
    return Response.json({ text });
  });
  const clearInterval = vi.fn();
  const chrome = {
    runtime: { onInstalled: { addListener: vi.fn() }, getPlatformInfo: vi.fn().mockResolvedValue({}) },
    contextMenus: { create: vi.fn(), onClicked: { addListener: (fn: typeof click) => { click = fn; } } },
    tabs: { sendMessage }, scripting: { insertCSS: vi.fn(), executeScript: vi.fn() },
    storage: { sync: { get: vi.fn(async defaults => ({ ...defaults,
      cleanMode: 'solid',
      ...(options.direct ? { translationMode: 'direct', apiKey: 'test-key', modelPreference: options.modelPreference || 'auto' } : {}),
    })) } },
  };
  const context = vm.createContext({ crypto:webcrypto, chrome, fetch, console, URL, Blob, FormData, Uint8Array, btoa, atob, AbortSignal, AbortController,
    setTimeout, clearTimeout, DOMException, Response, setInterval: vi.fn(() => 1), clearInterval });
  context.importScripts = (...files: string[]) => files.forEach(file=>vm.runInContext(read(file), context));
  vm.runInContext(read('background.js'), context);
  return { context, fetch, sendMessage, clearInterval, chrome,
    run: () => click({ menuItemId: 'superk-translate-image', srcUrl: 'https://manga.test/page.png', frameId: 7 }, { id: 1 }),
  };
}

describe('Chrome extension translation workflow', () => {
  it('loads a PNG without FileReader, calls the existing API, and returns overlays to the selected frame', async () => {
    const app = setup();
    await app.run();
    expect(app.fetch).toHaveBeenCalledWith('http://127.0.0.1:3000/api/translate', expect.anything());
    const translateCall = app.fetch.mock.calls.find(c => c[0] === 'http://127.0.0.1:3000/api/translate') as unknown as [string, RequestInit];
    const body = JSON.parse(translateCall[1].body as string);
    expect(body).toMatchObject({
      imageBase64: 'AH//', mimeType: 'image/png', targetLang: 'Thai',
      apiKey: 'test-key', allowPreview: false,
    });
    expect(app.sendMessage).toHaveBeenLastCalledWith(1, expect.objectContaining({
      action: 'TRANSLATION_REVIEW_REQUIRED',
      payload: expect.objectContaining({
        bubbles: [expect.objectContaining({ t: 'สวัสดี', original_text:'Hello', box: [10, 20, 100, 200] })],
        sourceRevision: expect.stringMatching(/^[a-f0-9]{64}$/),
        sourceImage: expect.stringMatching(/^data:image\/png;base64,/),
      }),
    }), { frameId: 7 });
    expect(app.clearInterval).toHaveBeenCalledWith(1);
  });

  it('routes Direct-mode translation through the shared SuperK router when the server is available', async () => {
    const app = setup({ direct: true });
    await app.run();

    const translateCall = app.fetch.mock.calls.find(c => c[0] === 'http://127.0.0.1:3000/api/translate') as unknown as [string, RequestInit];
    expect(translateCall).toBeTruthy();
    const body = JSON.parse(translateCall[1].body as string);
    expect(body).toMatchObject({
      apiKey: 'test-key',
      modelPreference: 'auto',
      mimeType: 'image/png',
    });

    const listCall = app.fetch.mock.calls.find(c => c[0] === 'https://generativelanguage.googleapis.com/v1beta/models');
    const generateCalls = app.fetch.mock.calls.filter(c => (c[0] as string).includes(':generateContent'));
    expect(listCall).toBeUndefined();
    expect(generateCalls).toHaveLength(0);
  });

  it('does not bypass shared-router cooldown or overload responses in Direct mode', async () => {
    const app = setup({ direct: true, serverTranslateFails: true });
    await app.run();

    expect(app.fetch.mock.calls.filter(c => (c[0] as string).includes(':generateContent'))).toHaveLength(0);
    expect(app.fetch.mock.calls.find(c => c[0] === 'https://generativelanguage.googleapis.com/v1beta/models')).toBeUndefined();
    expect(app.sendMessage).toHaveBeenLastCalledWith(1, expect.objectContaining({
      action: 'TRANSLATION_ERROR',
      error: 'Shared router unavailable',
    }), { frameId: 7 });
  });

  it('does not start offline Direct routing after the shared server request times out', async () => {
    const app = setup({ direct: true, serverTranslateTimeout: true });
    await app.run();

    expect(app.fetch.mock.calls.filter(c => (c[0] as string).includes(':generateContent'))).toHaveLength(0);
    expect(app.fetch.mock.calls.find(c => c[0] === 'https://generativelanguage.googleapis.com/v1beta/models')).toBeUndefined();
    expect(app.sendMessage).toHaveBeenLastCalledWith(1, expect.objectContaining({
      action: 'TRANSLATION_ERROR',
      error: expect.stringContaining('เกินเวลา'),
    }), { frameId: 7 });
  });

  it('uses dynamic discovery only as an offline Direct-mode fallback and has no fixed model hierarchy', async () => {
    const app = setup({
      direct: true,
      serverTranslateUnreachable: true,
      directResponses: [
        { status: 200, data: { candidates: [{ content: { parts: [{ text: JSON.stringify({ bubbles: [{ t: 'ผลลัพธ์ออฟไลน์', original_text:'offline source', box: [0, 0, 100, 100] }] }) }] } }] } },
      ],
    });
    await app.run();

    const listCall = app.fetch.mock.calls.find(c => c[0] === 'https://generativelanguage.googleapis.com/v1beta/models');
    expect(listCall).toBeTruthy();

    const generateCalls = app.fetch.mock.calls.filter(c => (c[0] as string).includes(':generateContent')) as unknown as [string, RequestInit][];
    expect(generateCalls).toHaveLength(1);
    expect(generateCalls[0][0]).toContain('/models/gemini-dynamic-test:generateContent');
    expect(JSON.parse(generateCalls[0][1].body as string).contents[0].parts[1].inline_data.mime_type).toBe('image/png');
    expect((generateCalls[0][1].headers as Record<string, string>)['x-goog-api-key']).toBe('test-key');

    expect(app.sendMessage).toHaveBeenLastCalledWith(1, expect.objectContaining({
      action: 'TRANSLATION_REVIEW_REQUIRED',
      payload: expect.objectContaining({
        bubbles: [expect.objectContaining({ t: 'ผลลัพธ์ออฟไลน์', original_text:'offline source', box: [0, 0, 100, 100] })],
        sourceRevision: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    }), { frameId: 7 });
  });

  it('preserves manual model preference through shared routing in Direct mode', async () => {
    const app = setup({ direct: true, modelPreference: 'gemini-3-flash' });
    await app.run();

    const translateCall = app.fetch.mock.calls.find(c => c[0] === 'http://127.0.0.1:3000/api/translate') as unknown as [string, RequestInit];
    expect(JSON.parse(translateCall[1].body as string)).toMatchObject({
      apiKey: 'test-key',
      modelPreference: 'gemini-3-flash',
    });
    expect(app.fetch.mock.calls.filter(c => (c[0] as string).includes(':generateContent'))).toHaveLength(0);
  });

  it('surfaces Google Safety Filter without hiding as quota error', async () => {
    const app = setup({
      direct: true,
      serverTranslateUnreachable: true,
      directResponses: [
        { status: 200, data: { candidates: [{ finishReason: 'SAFETY' }] } },
      ],
    });
    await app.run();

    expect(app.sendMessage).toHaveBeenLastCalledWith(1, expect.objectContaining({
      action: 'TRANSLATION_ERROR',
      error: expect.stringContaining('ตัวกรองความปลอดภัย'),
    }), { frameId: 7 });
  });

  it('does not translate failed image downloads', async () => {
    const app = setup({ failImage: true }); await app.run();
    expect(app.fetch).toHaveBeenCalledTimes(1);
    expect(app.sendMessage).toHaveBeenLastCalledWith(1, expect.objectContaining({ action: 'TRANSLATION_ERROR' }), { frameId: 7 });
    expect(app.clearInterval).toHaveBeenCalled();
  });

  it('surfaces backend errors', async () => {
    const app = setup({ failServer: true }); await app.run();
    expect(app.sendMessage).toHaveBeenLastCalledWith(1, expect.objectContaining({ error: 'Missing server key' }), { frameId: 7 });
  });

  it('injects both CSS and script into an already-open tab', async () => {
    const app = setup(); app.sendMessage.mockRejectedValueOnce(new Error('No receiver')); await app.run();
    expect(app.chrome.scripting.insertCSS).toHaveBeenCalledWith({ target: { tabId: 1, frameIds: [7] }, files: ['content.css'] });
    expect(app.chrome.scripting.executeScript).toHaveBeenCalled();
  });

  it('rejects invalid server URLs and malformed AI coordinates', () => {
    const { context } = setup();
    for (const url of ['javascript:alert(1)', 'https://user:pass@test.com', 'https://test.com?key=secret']) {
      expect(() => context.SuperKServer.normalizeUrl(url)).toThrow();
    }
    expect(context.SuperKServer.normalizeUrl('http://localhost:3000/')).toBe('http://localhost:3000');
    expect(context.SuperKServer.normalizeUrl('https://superk.example.com/')).toBe('https://superk.example.com');
    expect(() => context.SuperKServer.normalizeUrl('http://remote.example.com')).toThrow();
    expect(() => context.SuperKServer.parseResult('{"bubbles":[{"t":"x","box":[0,0,1001,2]}]}')).toThrow();
  });
});
