import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import * as policy from '@/lib/extension/strictParity';

const helpersScript = readFileSync('chrome-extension/content-ui-helpers.js', 'utf8');
const script = readFileSync('chrome-extension/content.js', 'utf8');
afterEach(() => {
  document.querySelector<HTMLButtonElement>('[data-action="close"]')?.click();
  document.body.innerHTML = '';
  delete (globalThis as Record<string, unknown>).__superKLoaded;
  vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers();
});

function setup() {
  vi.useFakeTimers();
  let listener: (message: unknown) => void;
  const addListener = vi.fn(fn => { listener = fn; });
  vi.stubGlobal('chrome', { runtime: { onMessage: { addListener } } });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('SuperKPolicy', { ...policy, extensionDisplayedText: (bubble: { t?: string; translated?: string }) => bubble.t || bubble.translated || '', inspectExtensionOutput: () => ({ status: 'eligible' }) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(new Proxy({}, {
    get: () => vi.fn(),
  }) as CanvasRenderingContext2D);
  document.body.innerHTML = '<img src="https://manga.test/page.png">';
  const img = document.querySelector('img')!;
  const rect = { top: 0, left: 0, width: 600, height: 900 };
  vi.spyOn(img, 'getBoundingClientRect').mockImplementation(() => ({ ...rect }) as DOMRect);
  window.eval(helpersScript);
  window.eval(script);
  return { rect, addListener, send: (message: object) => listener({ imageUrl: img.src, ...message }) };
}

it('hides both white mask and translation when showing the original, and scales both on resize', () => {
  const app = setup();
  app.send({ action: 'TRANSLATION_SUCCESS', cleanMode: 'solid', bubbles: [{ t: 'สวัสดี', box: [0, 0, 200, 200] }] });
  const canvas = document.querySelector('canvas')!;
  const layer = canvas.parentElement!;
  document.querySelector<HTMLButtonElement>('[data-action="toggle"]')!.click();
  expect(layer.style.visibility).toBe('hidden');
  document.querySelector<HTMLButtonElement>('[data-action="toggle"]')!.click();
  expect(layer.style.visibility).toBe('visible');
  app.rect.width = 300; app.rect.height = 450;
  window.dispatchEvent(new Event('resize'));
  expect(layer.style.width).toBe('600px');
  expect(layer.style.transform).toBe('scale(0.5, 0.5)');
  document.querySelector<HTMLButtonElement>('[data-action="close"]')!.click();
  expect(document.querySelector('.superk-overlay-container')).toBeNull();
});

it('does not add a white mask in stroke mode and tolerates reinjection', () => {
  const app = setup(); window.eval(script);
  expect(app.addListener).toHaveBeenCalledTimes(1);
  app.send({ action: 'TRANSLATION_SUCCESS', cleanMode: 'stroke', bubbles: [{ t: 'x', box: [0, 0, 100, 100] }] });
  expect(document.querySelector('canvas')).toBeNull();
  expect(document.querySelector('.superk-text-bubble')).not.toBeNull();
});

it('renders inpainted clean image without flat white canvas mask when cleanImageBase64 is provided', () => {
  const app = setup();
  app.send({
    action: 'TRANSLATION_SUCCESS',
    cleanMode: 'inpainting',
    cleanImageBase64: 'fake-png-data',
    bubbles: [{ t: 'สวัสดีชาวโลก', box: [10, 10, 200, 200] }],
  });
  expect(document.querySelector('.superk-clean-image')).not.toBeNull();
  expect(document.querySelector('canvas')).toBeNull();
  expect(document.querySelector('.superk-text-bubble')).not.toBeNull();
});

it('renders an actionable error badge with a retry button on translation error', () => {
  const app = setup();
  const sendMessageMock = vi.fn();
  (globalThis as any).chrome.runtime.sendMessage = sendMessageMock;

  app.send({ action: 'TRANSLATION_ERROR', error: 'Inpainting failed: backend offline' });
  const badge = document.querySelector('.superk-error')!;
  expect(badge).not.toBeNull();
  expect(badge.textContent).toContain('Inpainting failed');

  const retryBtn = badge.querySelector<HTMLButtonElement>('button[data-action="retry"]')!;
  expect(retryBtn).not.toBeNull();
  retryBtn.click();
  expect(sendMessageMock).toHaveBeenCalledWith(expect.objectContaining({
    action: 'RETRY_TRANSLATE',
    imageUrl: 'https://manga.test/page.png',
  }));
});

it('observes only the target image (ResizeObserver + src attrs), not document.body', () => {
  const app = setup();
  const observeCalls: Array<{ target: Element | null; options: any }> = [];
  const disconnectSpy = vi.fn();
  class FakeRO { observe(target: Element) { observeCalls.push({ target, options: 'resize' }); } disconnect = disconnectSpy; }
  class FakeMO { observe(target: Element, options: any) { observeCalls.push({ target, options }); } disconnect = disconnectSpy; }
  vi.stubGlobal('ResizeObserver', FakeRO);
  vi.stubGlobal('MutationObserver', FakeMO);

  app.send({ action: 'TRANSLATION_SUCCESS', cleanMode: 'solid', bubbles: [{ t: 'สวัสดี', box: [0, 0, 200, 200] }] });

  const img = document.querySelector('img');
  expect(observeCalls).toHaveLength(2);
  expect(observeCalls[0].target).toBe(img);
  expect(observeCalls[1].target).toBe(img);
  expect(observeCalls[1].options.attributeFilter).toContain('src');

  window.history.pushState({}, '', '/chapter-2/page-2');
  vi.advanceTimersByTime(2_000);
  expect(disconnectSpy).toHaveBeenCalledTimes(2);
});

it('keeps the overlay beyond two minutes and cleans up on SPA navigation', () => {
  const app = setup();
  app.send({ action: 'TRANSLATION_SUCCESS', cleanMode: 'solid', bubbles: [{ t: 'สวัสดี', box: [0, 0, 200, 200] }] });
  expect(document.querySelector('.superk-overlay-container')).not.toBeNull();

  // A reader may stay on one page for many minutes.
  vi.advanceTimersByTime(125_000);
  expect(document.querySelector('.superk-overlay-container')).not.toBeNull();

  // Leaving the page (SPA navigation without reload) removes overlays.
  // (Unique path: window state persists across tests in this file.)
  window.history.pushState({}, '', '/chapter-3/page-3');
  vi.advanceTimersByTime(2_000);
  expect(document.querySelector('.superk-overlay-container')).toBeNull();
});

it('removes the scrim resize listener whenever the scrim is removed', () => {
  const app = setup();
  const removeSpy = vi.spyOn(window, 'removeEventListener');
  app.send({ action: 'TRANSLATION_START' });
  expect(document.querySelector('.superk-loading-scrim-container')).not.toBeNull();

  // Starting a new translation removes the old scrim: its resize listener
  // must go with it instead of leaking until the next window resize.
  app.send({ action: 'TRANSLATION_START' });
  expect(removeSpy).toHaveBeenCalledWith('resize', expect.any(Function));
});

it('renders centered loading scrim overlay without mutating img.parentElement.style.position on TRANSLATION_START', () => {
  const app = setup();
  const img = document.querySelector('img')!;
  const initialParentPosition = img.parentElement?.style.position || '';

  app.send({ action: 'TRANSLATION_START' });

  // Verify zero parent style mutation (no unwanted scrollbar)
  expect(img.parentElement?.style.position).toBe(initialParentPosition);

  // Verify centered loading scrim container on document.body
  const scrimContainer = document.querySelector<HTMLElement>('.superk-loading-scrim-container')!;
  expect(scrimContainer).not.toBeNull();
  expect(scrimContainer.style.position).toBe('absolute');
  expect(scrimContainer.style.overflow).toBe('hidden');
  expect(scrimContainer.style.width).toBe('600px');
  expect(scrimContainer.style.height).toBe('900px');

  // Verify centered loading card and SuperK emblem
  const card = scrimContainer.querySelector('.superk-loading-card')!;
  expect(card).not.toBeNull();
  expect(card.querySelector('.superk-loading-logo')).not.toBeNull();
  expect(card.querySelector('.superk-loading-ring')).not.toBeNull();
  expect(card.textContent).toContain('กำลังแปล');
});

it('activates compact mode for small panels (< 180px) and hides text', () => {
  const app = setup();
  app.rect.width = 120;
  app.rect.height = 150;

  app.send({ action: 'TRANSLATION_START' });

  const scrimContainer = document.querySelector<HTMLElement>('.superk-loading-scrim-container')!;
  expect(scrimContainer).not.toBeNull();
  expect(scrimContainer.classList.contains('superk-compact')).toBe(true);
});

it('cleans up loading scrim when translation succeeds or encounters an error', () => {
  const app = setup();

  // Start -> loading scrim exists
  app.send({ action: 'TRANSLATION_START' });
  expect(document.querySelector('.superk-loading-scrim-container')).not.toBeNull();

  // Success -> loading scrim removed
  app.send({ action: 'TRANSLATION_SUCCESS', cleanMode: 'stroke', bubbles: [{ t: 'เสร็จสิ้น', box: [0, 0, 50, 50] }] });
  expect(document.querySelector('.superk-loading-scrim-container')).toBeNull();

  // Start again -> loading scrim exists
  app.send({ action: 'TRANSLATION_START' });
  expect(document.querySelector('.superk-loading-scrim-container')).not.toBeNull();

  // Error -> loading scrim removed and error displayed
  app.send({ action: 'TRANSLATION_ERROR', error: 'ข้อผิดพลาดทดสอบ' });
  expect(document.querySelector('.superk-loading-scrim-container')).toBeNull();
  expect(document.querySelector('.superk-error')).not.toBeNull();
});

it('blocks translation overlay and shows review badge with editor button upon receiving TRANSLATION_REVIEW_REQUIRED even when bubbles exist', () => {
  const app = setup();
  app.send({ action: 'TRANSLATION_START' });
  expect(document.querySelector('.superk-loading-scrim-container')).not.toBeNull();

  app.send({
    action: 'TRANSLATION_REVIEW_REQUIRED',
    payload: {
      bubbles: [{ t: 'คำแปลตรงหน้า', box: [10, 20, 100, 200] }],
      cleanMode: 'stroke',
    },
  });

  expect(document.querySelector('.superk-loading-scrim-container')).toBeNull();
  expect(document.querySelector('.superk-text-bubble')).toBeNull();
  const error = document.querySelector('.superk-error');
  expect(error).not.toBeNull();
  expect(error?.textContent).toContain('ตรวจจากต้นฉบับใน SuperK ก่อนอ่านคำแปล');
  const buttons = Array.from(error?.querySelectorAll('button') ?? []);
  expect(buttons.some((button) => button.textContent === 'ตรวจจากต้นฉบับใน SuperK')).toBe(true);
});

it('falls back to review error badge when TRANSLATION_REVIEW_REQUIRED has no bubbles', () => {
  const app = setup();
  app.send({
    action: 'TRANSLATION_REVIEW_REQUIRED',
    payload: { bubbles: [] },
  });

  const error = document.querySelector('.superk-error');
  expect(error).not.toBeNull();
  expect(error?.textContent).toContain('ตรวจจากต้นฉบับใน SuperK ก่อนอ่านคำแปล');
  expect(document.querySelector('.superk-text-bubble')).toBeNull();
});

it('does not render overlay bubbles when TRANSLATION_REVIEW_REQUIRED is script-blocked', () => {
  const app = setup();
  app.send({
    action: 'TRANSLATION_REVIEW_REQUIRED',
    payload: {
      bubbles: [{ t: 'คำแปลที่ควรถูกบล็อก', box: [10, 20, 100, 200] }],
      cleanMode: 'stroke',
      eligibility: { scriptStatus: 'blocked' },
    },
  });

  expect(document.querySelector('.superk-text-bubble')).toBeNull();
  const error = document.querySelector('.superk-error');
  expect(error).not.toBeNull();
  expect(error?.textContent).toContain('ตรวจจากต้นฉบับใน SuperK ก่อนอ่านคำแปล');
});

it('renders clean canvas mask as graceful fallback when cleanMode is inpainting but cleanImageBase64 is absent', () => {
  const app = setup();
  app.send({
    action: 'TRANSLATION_SUCCESS',
    cleanMode: 'inpainting',
    cleanImageBase64: null,
    bubbles: [{ t: 'ข้อความแปล', box: [10, 20, 100, 200] }],
  });

  expect(document.querySelector('.superk-clean-image')).toBeNull();
  expect(document.querySelector('canvas.superk-clean-canvas')).not.toBeNull();
  expect(document.querySelector('.superk-text-bubble')).not.toBeNull();
});


