import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { document.body.innerHTML = ''; vi.unstubAllGlobals(); });

it('loads the default backend and saves a normalized URL without requiring a Gemini key', async () => {
  const html = readFileSync('chrome-extension/popup.html', 'utf8');
  document.body.innerHTML = html.match(/<body>([\s\S]*)<\/body>/)![1];
  const set = vi.fn().mockResolvedValue(undefined);
  const syncRemove = vi.fn().mockResolvedValue(undefined);
  const localSet = vi.fn().mockResolvedValue(undefined);
  const localRemove = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('chrome', {
    storage: {
      sync: { get: async (defaults: object) => defaults, set, remove: syncRemove },
      local: { get: async (defaults: object) => defaults, set: localSet, remove: localRemove },
    },
  });
  window.eval(readFileSync('chrome-extension/policy.js', 'utf8'));
  window.eval(readFileSync('chrome-extension/server.js', 'utf8'));
  // Register exactly once, then trigger the popup's normal initialization.
  window.eval(readFileSync('chrome-extension/popup.js', 'utf8'));
  document.dispatchEvent(new Event('DOMContentLoaded'));
  await vi.waitFor(() => expect((document.getElementById('serverUrl') as HTMLInputElement).value).toBe('http://127.0.0.1:3000'));
  expect(document.querySelectorAll('#targetLang option').length).toBeGreaterThan(80);
  expect((document.getElementById('apiKey') as HTMLInputElement).required).toBe(false);
  (document.getElementById('serverUrl') as HTMLInputElement).value = 'https://superk.example/';
  (document.getElementById('apiKey') as HTMLInputElement).value = 'AIzaSyLocalOnlyTestKey1234567890';
  document.getElementById('settingsForm')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await vi.waitFor(() => expect(set).toHaveBeenCalledWith(expect.objectContaining({
    translationMode: 'server', serverUrl: 'https://superk.example',
  })));
  await vi.waitFor(() => expect(localSet).toHaveBeenCalledWith({ apiKey: 'AIzaSyLocalOnlyTestKey1234567890' }));
  // Secrets (apiKey and pairingToken) must never be persisted to chrome.storage.sync (FND-12).
  const syncedPayload = set.mock.calls[0][0] as Record<string, unknown>;
  expect(syncedPayload).not.toHaveProperty('apiKey');
  expect(syncedPayload).not.toHaveProperty('pairingToken');
  const mode = document.getElementById('translationMode') as HTMLSelectElement;
  mode.value = 'direct'; mode.dispatchEvent(new Event('change'));
  expect(document.getElementById('serverSettings')!.hidden).toBe(true);
  expect(document.getElementById('directSettings')!.hidden).toBe(false);
  expect(document.querySelectorAll('#targetLang option').length).toBeGreaterThan(80);
  expect((document.getElementById('apiKey') as HTMLInputElement).required).toBe(true);
});
