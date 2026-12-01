(() => {
if (globalThis.SuperKContentHelpers) return;

function ensureViewportCaptureHost(dataUrl) {
  if (typeof document === 'undefined' || !document.body) return null;
  let wrapper = document.getElementById('superk-viewport-capture-wrapper');
  let img = document.getElementById('superk-viewport-capture-img');
  if (!wrapper || !img) {
    wrapper = document.createElement('div');
    wrapper.id = 'superk-viewport-capture-wrapper';
    wrapper.style.cssText = [
      'position: fixed',
      'inset: 0',
      'width: 100vw',
      'height: 100vh',
      'z-index: 99990',
      'background: rgba(9, 9, 11, 0.92)',
      'display: flex',
      'align-items: center',
      'justify-content: center',
    ].join(';');

    img = document.createElement('img');
    img.id = 'superk-viewport-capture-img';
    img.alt = 'SuperK Viewport Capture';
    img.style.cssText = 'width: 100vw; height: 100vh; object-fit: contain; display: block; user-select: none;';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '✕ ปิดภาพแคปหน้าจอ (Esc)';
    closeBtn.style.cssText = [
      'position: fixed',
      'top: 14px',
      'right: 18px',
      'z-index: 100005',
      'background: rgba(24, 24, 27, 0.92)',
      'color: #f4f4f5',
      'border: 1px solid rgba(255, 255, 255, 0.25)',
      'border-radius: 999px',
      'padding: 6px 14px',
      'font-size: 12px',
      'font-weight: 600',
      'cursor: pointer',
      'box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45)',
    ].join(';');
    const teardown = () => {
      const currentSrc = img.getAttribute('src') || dataUrl;
      removeExistingLoadingScrim(currentSrc);
      const ov = document.querySelector(`.superk-overlay-container[data-superk-for="${hashCode(currentSrc)}"]`);
      if (ov) ov.remove();
      wrapper.remove();
    };
    closeBtn.addEventListener('click', teardown);
    wrapper.appendChild(img);
    wrapper.appendChild(closeBtn);
    document.body.appendChild(wrapper);
  }
  if (img.src !== dataUrl) {
    img.src = dataUrl;
  }
  return img;
}

// Helper: Find target image element on page by URL or context
function findImageElement(imageUrl) {
  if (!imageUrl || typeof imageUrl !== 'string') return null;
  const images = Array.from(document.querySelectorAll('img'));
  // Try exact match
  let target = images.find(img => img.src === imageUrl || img.currentSrc === imageUrl);
  if (target) return target;

  // For viewport screenshot captures on canvas-locked pages, mount a viewport host <img>
  if (imageUrl.startsWith('data:image/')) {
    return ensureViewportCaptureHost(imageUrl);
  }
  
  // Try matching filename or substring
  const urlFilename = imageUrl.split('/').pop().split('?')[0];
  if (urlFilename && urlFilename.length > 5) {
    target = images.find(img => img.src.includes(urlFilename));
    if (target) return target;
  }
  return null;
}

// 1. Handle Translation Start (Show Centered Loading Scrim Overlay)
function createLoadingScrim(img, imageUrl) {
  removeExistingLoadingScrim(imageUrl);

  const imgRect = img.getBoundingClientRect();
  const win = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null);
  const scrollX = win ? (win.scrollX || win.pageXOffset || 0) : 0;
  const scrollY = win ? (win.scrollY || win.pageYOffset || 0) : 0;

  const container = document.createElement('div');
  container.className = 'superk-loading-scrim-container';
  container.dataset.superkLoadingFor = hashCode(imageUrl);

  const isCompact = imgRect.width < 180 || imgRect.height < 180;
  if (isCompact) {
    container.classList.add('superk-compact');
  }

  container.style.cssText = `
    position: absolute;
    top: ${imgRect.top + scrollY}px;
    left: ${imgRect.left + scrollX}px;
    width: ${imgRect.width}px;
    height: ${imgRect.height}px;
    pointer-events: none;
    z-index: 99998;
    overflow: hidden;
    border-radius: 4px;
    display: flex;
    align-items: center;
    justify-content: center;
  `;

  const scrim = document.createElement('div');
  scrim.className = 'superk-loading-scrim';

  const card = document.createElement('div');
  card.className = 'superk-loading-card';
  card.innerHTML = `
    <div class="superk-loading-emblem-wrap">
      <div class="superk-loading-ring"></div>
      <svg class="superk-loading-logo" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" fill="#38bdf8"/>
      </svg>
    </div>
    <span class="superk-loading-text">SuperK กำลังแปลภาพนี้...</span>
  `;

  container.appendChild(scrim);
  container.appendChild(card);
  document.body.appendChild(container);

  const updateLoadingPosition = () => {
    if (!document.body.contains(container)) {
      win?.removeEventListener?.('resize', updateLoadingPosition);
      return;
    }
    const newRect = img.getBoundingClientRect();
    const newScrollX = win ? (win.scrollX || win.pageXOffset || 0) : 0;
    const newScrollY = win ? (win.scrollY || win.pageYOffset || 0) : 0;
    container.style.top = `${newRect.top + newScrollY}px`;
    container.style.left = `${newRect.left + newScrollX}px`;
    container.style.width = `${newRect.width}px`;
    container.style.height = `${newRect.height}px`;
  };
  win?.addEventListener?.('resize', updateLoadingPosition);
  // Deterministic teardown: removing the scrim must also drop its resize
  // listener, otherwise every translation leaks one until the next resize.
  container.__superkScrimDispose = () => {
    win?.removeEventListener?.('resize', updateLoadingPosition);
  };

  return container;
}

function removeExistingLoadingScrim(imageUrl) {
  const hash = hashCode(imageUrl);
  const existing = document.querySelectorAll(`.superk-loading-scrim-container[data-superk-loading-for="${hash}"]`);
  existing.forEach(el => {
    el.__superkScrimDispose?.();
    el.remove();
  });
}

const EXT_THAI_PRE_PROTECT_RE = /(ด้วยเนี่ย|รึเปล่า|หรือเปล่า|เหรอ|รึยัง|รึไง)/gu;
const EXT_THAI_STOLEN_CODA_RE = /^([งกนมดบยว])(ด้วยเนี่ย|เนี่ย|มั้ง|มั้ย|งี้|งั้น|รึเปล่า|รึยัง|รึไง|รึ|น่ะ|ล่ะ|อ่ะ|อะ|วะ|เว้ย|โว้ย|ฟะ|เฟ้ย|แฮะ|แหละ|จัง|จ้ะ|จ๋า|ฮะ)(?:[?!.~…"'”’)\]]*)$/u;

function segmentThaiForExtension(text) {
  if (typeof Intl === 'undefined' || !Intl.Segmenter) return text.split(/\s+/);
  try {
    const segmenter = new Intl.Segmenter('th', { granularity: 'word' });
    const rawParts = [];
    let lastIdx = 0;
    for (const m of text.matchAll(EXT_THAI_PRE_PROTECT_RE)) {
      const idx = m.index ?? 0;
      if (idx > lastIdx) {
        for (const p of segmenter.segment(text.slice(lastIdx, idx))) rawParts.push({ segment: p.segment, isWordLike: p.isWordLike });
      }
      const token = m[0];
      if (token === 'ด้วยเนี่ย') rawParts.push({ segment: 'ด้วย', isWordLike: true }, { segment: 'เนี่ย', isWordLike: true });
      else if (token === 'รึเปล่า') rawParts.push({ segment: 'รึ', isWordLike: true }, { segment: 'เปล่า', isWordLike: true });
      else if (token === 'หรือเปล่า') rawParts.push({ segment: 'หรือ', isWordLike: true }, { segment: 'เปล่า', isWordLike: true });
      else if (token === 'รึยัง') rawParts.push({ segment: 'รึ', isWordLike: true }, { segment: 'ยัง', isWordLike: true });
      else if (token === 'รึไง') rawParts.push({ segment: 'รึ', isWordLike: true }, { segment: 'ไง', isWordLike: true });
      else rawParts.push({ segment: token, isWordLike: true });
      lastIdx = idx + token.length;
    }
    if (lastIdx < text.length) {
      for (const p of segmenter.segment(text.slice(lastIdx))) rawParts.push({ segment: p.segment, isWordLike: p.isWordLike });
    }
    const repaired = [];
    for (let i = 0; i < rawParts.length; i++) {
      const cur = rawParts[i];
      const prev = repaired[repaired.length - 1];
      const match = cur.segment.match(EXT_THAI_STOLEN_CODA_RE);
      if (match && prev && prev.isWordLike && /[\u0E01-\u0E4E]$/u.test(prev.segment)) {
        const candidateWord = prev.segment + match[1];
        if (Array.from(segmenter.segment(candidateWord)).length === 1) {
          prev.segment = candidateWord;
          repaired.push({ segment: match[2], isWordLike: true });
          continue;
        }
      }
      repaired.push(cur);
    }
    const merged = [];
    for (const part of repaired) {
      if (/^[\p{Pd}\p{Pe}\p{Pf}\p{Po}]+$/u.test(part.segment) && merged.length > 0 && !/^\s+$/u.test(merged[merged.length - 1])) {
        merged[merged.length - 1] += part.segment;
      } else {
        merged.push(part.segment);
      }
    }
    return merged;
  } catch {
    return text.split(/\s+/);
  }
}

function wrapTextAdaptive(text, safeW, safeH, fs, fontFamily, isOval) {
  const words = segmentThaiForExtension(text);

  const tempCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const tempCtx = tempCanvas ? tempCanvas.getContext('2d') : null;
  const measure = (str) => {
    if (tempCtx && typeof tempCtx.measureText === 'function') {
      tempCtx.font = `bold ${fs}px ${fontFamily}`;
      const m = tempCtx.measureText(str);
      if (m && typeof m.width === 'number') return m.width;
    }
    return str.length * (fs * 0.6);
  };

  const lineH = fs * 1.30;
  const estLines = Math.max(1, Math.round(safeH / lineH));
  const getLineMaxW = (lineIdx, totalLines) => {
    if (!isOval || totalLines <= 1) return safeW;
    const v = ((lineIdx + 0.5) / totalLines - 0.5) * 2;
    const chord = Math.sqrt(Math.max(0.2, 1 - v * v));
    return safeW * chord * 0.95;
  };

  let best = [text];
  for (let tryLines = Math.max(1, estLines - 1); tryLines <= estLines + 2; tryLines++) {
    const lines = [];
    let cur = '';
    let lIdx = 0;
    for (const w of words) {
      const allowed = getLineMaxW(lIdx, tryLines);
      const test = cur ? (cur + w) : w;
      if (measure(test) > allowed && cur) {
        lines.push(cur);
        cur = w;
        lIdx++;
      } else {
        cur = test;
      }
    }
    if (cur) lines.push(cur);
    best = lines;
    if (lines.length * lineH <= safeH) break;
  }
  return best;
}

function fitTextInBubble(text, width, height, fontFamily, fontSizeMultiplier = 1.0) {
  const minFs = 12;
  const maxFs = Math.max(minFs, Math.round(Math.min(height * 0.5, width * 0.5, 48) * fontSizeMultiplier));
  let best = { fontSize: minFs, lines: [text], lineHeight: minFs * 1.3 };

  for (let fs = maxFs; fs >= minFs; fs--) {
    const lines = wrapTextAdaptive(text, width * 0.88, height * 0.88, fs, fontFamily, true);
    const lineH = fs * 1.30;
    const totalH = lines.length * lineH;
    if (totalH <= height * 0.90) {
      return { fontSize: fs, lines, lineHeight: lineH };
    }
    if (fs === minFs) {
      best = { fontSize: fs, lines, lineHeight: lineH };
    }
  }
  return best;
}

function showErrorBadge(img, message) {
  const badge = document.createElement('div');
  badge.className = 'superk-status-badge superk-error';
  badge.id = `superk-badge-${hashCode(img.src)}`;

  const text = document.createElement('span');
  text.textContent = `❌ ${message}`;

  const actions = document.createElement('div');
  actions.className = 'superk-error-actions';
  actions.style.cssText = 'display:inline-flex;gap:6px;align-items:center;margin-left:8px;';

  const retryBtn = document.createElement('button');
  retryBtn.className = 'superk-retry-btn';
  retryBtn.textContent = '🔄 ลองใหม่';
  retryBtn.setAttribute('data-action', 'retry');
  retryBtn.style.cssText = 'background:#f59e0b;color:#fff;border:none;padding:2px 8px;border-radius:4px;cursor:pointer;font-size:12px;';
  retryBtn.addEventListener('click', () => {
    badge.remove();
    if (typeof chrome !== 'undefined' && chrome?.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ action: 'RETRY_TRANSLATE', imageUrl: img.src });
    }
  });

  const close = document.createElement('button');
  close.textContent = '✕';
  close.setAttribute('aria-label', 'ปิดข้อความแจ้งเตือน');
  close.addEventListener('click', () => badge.remove());

  actions.append(retryBtn, close);
  badge.append(text, actions);
  positionBadgeOverImage(img, badge);
  setTimeout(() => badge.remove(), 10000);
}

// Helper: Show Toast
function showToast(img, message) {
  const toast = document.createElement('div');
  toast.className = 'superk-status-badge superk-success';
  toast.innerText = message;
  positionBadgeOverImage(img, toast);
  setTimeout(() => toast.remove(), 3000);
}

// Helper: Position Badge over target image attached cleanly to document.body
function positionBadgeOverImage(img, badge) {
  const imgRect = img.getBoundingClientRect();
  const win = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null);
  const scrollX = win ? (win.scrollX || win.pageXOffset || 0) : 0;
  const scrollY = win ? (win.scrollY || win.pageYOffset || 0) : 0;

  badge.style.position = 'absolute';
  badge.style.top = `${imgRect.top + scrollY + 12}px`;
  badge.style.left = `${imgRect.left + scrollX + imgRect.width / 2}px`;
  badge.style.transform = 'translateX(-50%)';
  badge.style.zIndex = '100000';
  document.body.appendChild(badge);
}

function removeExistingBadge(img) {
  const badges = document.querySelectorAll('.superk-status-badge');
  badges.forEach(el => el.remove());
}

// Simple Drag logic for text bubbles
function makeDraggable(el) {
  let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;
  el.onmousedown = dragMouseDown;

  function dragMouseDown(e) {
    if (document.activeElement === el && el.isContentEditable) return; // allow text selection
    e.preventDefault();
    pos3 = e.clientX;
    pos4 = e.clientY;
    document.onmouseup = closeDragElement;
    document.onmousemove = elementDrag;
  }

  function elementDrag(e) {
    e.preventDefault();
    pos1 = pos3 - e.clientX;
    pos2 = pos4 - e.clientY;
    pos3 = e.clientX;
    pos4 = e.clientY;
    el.style.top = (el.offsetTop - pos2) + "px";
    el.style.left = (el.offsetLeft - pos1) + "px";
  }

  function closeDragElement() {
    document.onmouseup = null;
    document.onmousemove = null;
  }
}

function hashCode(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

globalThis.SuperKContentHelpers = {
  ensureViewportCaptureHost,
  findImageElement,
  createLoadingScrim,
  removeExistingLoadingScrim,
  segmentThaiForExtension,
  wrapTextAdaptive,
  fitTextInBubble,
  showErrorBadge,
  showToast,
  positionBadgeOverImage,
  removeExistingBadge,
  makeDraggable,
  hashCode,
};
})();
