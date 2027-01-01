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
  
  // Try matching filename or substring within the same origin (ML-F12)
  const urlFilename = imageUrl.split('/').pop().split('?')[0];
  if (urlFilename && urlFilename.length > 5) {
    let targetOrigin = null;
    try {
      targetOrigin = new URL(imageUrl).origin;
    } catch {
      targetOrigin = null;
    }
    target = images.find((img) => {
      if (!img.src || !img.src.includes(urlFilename)) return false;
      if (!targetOrigin) return true;
      try {
        return new URL(img.src).origin === targetOrigin;
      } catch {
        return false;
      }
    });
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

function removeExistingBadge() {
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

const SAFE_CSS_COLOR_RE =
  /^(?:#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}(?:\.\d+)?%?\s*,\s*\d{1,3}(?:\.\d+)?%?\s*,\s*\d{1,3}(?:\.\d+)?%?(?:\s*,\s*(?:0|1|0?\.\d+|\d{1,3}%))?\s*\))$/;
const SAFE_CSS_FONT_FAMILY_RE = /^[a-zA-Z0-9\u0E00-\u0E7F\s,'"-]{1,160}$/;

function sanitizeCssColor(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return SAFE_CSS_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

function sanitizeCssFontFamily(value, fallback = "'Itim', 'FC Subject', sans-serif") {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed || !SAFE_CSS_FONT_FAMILY_RE.test(trimmed)) return fallback;
  if (/(?:url|expression|import|javascript)/i.test(trimmed)) return fallback;
  return trimmed;
}

function sanitizeCleanImageSource(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif|avif|bmp);base64,[A-Za-z0-9+/=\s_-]+$/i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.includes(':')) {
    return null;
  }
  if (/^[A-Za-z0-9+/=\s_-]+$/.test(trimmed)) {
    return `data:image/png;base64,${trimmed}`;
  }
  return null;
}

function createCleanBackgroundLayer(
  bubbles,
  cleanMode,
  cleanImageBase64,
  objectFit,
  imgRect,
  renderW,
  renderH,
  offsetX,
  offsetY,
) {
  if (cleanImageBase64) {
    const safeSrc = sanitizeCleanImageSource(cleanImageBase64);
    if (!safeSrc) return null;
    const cleanImg = document.createElement('img');
    cleanImg.className = 'superk-clean-image';
    cleanImg.src = safeSrc;
    cleanImg.style.position = 'absolute';
    cleanImg.style.top = '0';
    cleanImg.style.left = '0';
    cleanImg.style.width = '100%';
    cleanImg.style.height = '100%';
    cleanImg.style.objectFit = ['contain', 'cover', 'fill', 'none', 'scale-down'].includes(objectFit) ? objectFit : 'fill';
    cleanImg.style.pointerEvents = 'none';
    cleanImg.style.zIndex = '1';
    return cleanImg;
  }
  if (cleanMode === 'stroke') return null;

  const cleanCanvas = document.createElement('canvas');
  cleanCanvas.className = 'superk-clean-canvas';
  cleanCanvas.width = Math.round(imgRect.width);
  cleanCanvas.height = Math.round(imgRect.height);
  cleanCanvas.style.cssText = `
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: 1;
  `;
  const cctx = cleanCanvas.getContext ? cleanCanvas.getContext('2d') : null;
  if (cctx) {
    bubbles.forEach(b => {
      if (!b.box || b.box.length !== 4) return;
      const rawYmin = Math.min(b.box[0], b.box[2]);
      const rawXmin = Math.min(b.box[1], b.box[3]);
      const rawYmax = Math.max(b.box[0], b.box[2]);
      const rawXmax = Math.max(b.box[1], b.box[3]);

      const x = offsetX + (rawXmin / 1000) * renderW;
      const y = offsetY + (rawYmin / 1000) * renderH;
      const w = ((rawXmax - rawXmin) / 1000) * renderW;
      const h = ((rawYmax - rawYmin) / 1000) * renderH;

      const padX = Math.max(4, Math.round(w * 0.06));
      const padY = Math.max(6, Math.round(h * 0.12));
      const mx = Math.max(0, x - padX);
      const my = Math.max(0, y - padY);
      const mw = Math.min(renderW - mx, w + padX * 2);
      const mh = Math.min(renderH - my, h + padY * 2);

      const radius = Math.min(8, mw / 4, mh / 4);
      const rawBgLum = b.styleProfile?.backgroundLuminance;
      const bgLum = typeof rawBgLum === 'number' && rawBgLum <= 1 ? rawBgLum * 255 : rawBgLum;
      cctx.fillStyle = (typeof bgLum === 'number' && bgLum <= 65) ? '#171717' : '#ffffff';
      cctx.beginPath();
      cctx.moveTo(mx + radius, my);
      cctx.lineTo(mx + mw - radius, my);
      cctx.quadraticCurveTo(mx + mw, my, mx + mw, my + radius);
      cctx.lineTo(mx + mw, my + mh - radius);
      cctx.quadraticCurveTo(mx + mw, my + mh, mx + mw - radius, my + mh);
      cctx.lineTo(mx + radius, my + mh);
      cctx.quadraticCurveTo(mx, my + mh, mx, my + mh - radius);
      cctx.lineTo(mx, my + radius);
      cctx.quadraticCurveTo(mx, my, mx + radius, my);
      cctx.closePath();
      cctx.fill();
    });
  }
  return cleanCanvas;
}

function resolveBubbleOverlayStyle(bubble, pageStyle, textColor, textOutline) {
  const bubbleProfile = bubble.styleProfile || {};
  const isManual = bubbleProfile.ownershipMode === 'manual' || bubbleProfile.source === 'manual';
  const shadowOff = isManual && bubbleProfile.manualShadowMode === 'off';

  const isMonoPage = bubbleProfile.isMonochromePage ?? pageStyle?.isMonochromePage ?? false;
  const monoConfidence = bubbleProfile.monochromeConfidence ?? pageStyle?.monochromeConfidence ?? 0;
  const isMonochromeAuto =
    isMonoPage === true &&
    monoConfidence >= 0.85 &&
    !isManual;

  // Keep cached, direct and server overlays aligned with the Web policy.
  const rawBgLum = bubbleProfile.backgroundLuminance;
  const bgLum = typeof rawBgLum === 'number' && rawBgLum <= 1 ? rawBgLum * 255 : rawBgLum;
  const rawSamples = Array.isArray(bubbleProfile.backgroundLuminanceSamples)
    ? bubbleProfile.backgroundLuminanceSamples.filter(value => typeof value === 'number' && Number.isFinite(value))
    : [];
  const bgSamples = rawSamples.map(value => value <= 1 ? value * 255 : value).sort((a, b) => a - b);
  const minSample = bgSamples[0];
  const maxSample = bgSamples[bgSamples.length - 1];
  const p20 = bgSamples.length ? bgSamples[Math.floor(bgSamples.length * 0.20)] : undefined;
  const p80 = bgSamples.length ? bgSamples[Math.floor(bgSamples.length * 0.80)] : undefined;
  const isMixedBg = bgSamples.length >= 2 &&
    ((maxSample - minSample >= 80 && (p20 ?? minSample) < 155) || (p20 !== undefined && p20 < 150));
  const needsContrastOutline = (typeof bgLum === 'number' && bgLum < 170) || isMixedBg;
  const useInvertedMonochrome = isMonochromeAuto && bubbleProfile.bwContrastMode === 'auto' &&
    typeof bgLum === 'number' && bgLum <= 65 && (p80 === undefined || p80 <= 115);
  const safeTextColor = sanitizeCssColor(textColor, '#000000');
  const safeTextOutline = sanitizeCssColor(textOutline, '#FFFFFF');
  const bubbleTextColor = isMonochromeAuto
    ? (useInvertedMonochrome ? '#ffffff' : '#000000')
    : sanitizeCssColor(bubbleProfile.fill, safeTextColor);
  const hasOutline = isMonochromeAuto
    ? (needsContrastOutline || useInvertedMonochrome)
    : bubbleProfile.hasOutline !== false;
  const bubbleTextOutline = isMonochromeAuto
    ? (useInvertedMonochrome ? '#000000' : '#ffffff')
    : sanitizeCssColor(bubbleProfile.outline, safeTextOutline);
  const rawOutlineRatio = Number(bubbleProfile.outlineWidthRatio);
  const outlineRatio = isMonochromeAuto && hasOutline
    ? 0.22
    : Math.max(0.04, Math.min(0.30, Number.isFinite(rawOutlineRatio) && rawOutlineRatio > 0 ? rawOutlineRatio : 0.09));

  const outlineShadows = hasOutline ? [
    `-${outlineRatio}em -${outlineRatio}em 0 ${bubbleTextOutline}`,
    `${outlineRatio}em -${outlineRatio}em 0 ${bubbleTextOutline}`,
    `-${outlineRatio}em ${outlineRatio}em 0 ${bubbleTextOutline}`,
    `${outlineRatio}em ${outlineRatio}em 0 ${bubbleTextOutline}`,
    `0 ${outlineRatio}em 0 ${bubbleTextOutline}`,
    `0 -${outlineRatio}em 0 ${bubbleTextOutline}`,
    `${outlineRatio}em 0 0 ${bubbleTextOutline}`,
    `-${outlineRatio}em 0 0 ${bubbleTextOutline}`,
  ] : [];

  const standardShadow = (shadowOff || isMonochromeAuto)
    ? null
    : '0.08em 0.08em 0.15em rgba(30, 30, 30, 0.80)';

  const textShadowValue = [...outlineShadows, standardShadow].filter(Boolean).join(', ') || 'none';
  return { bubbleTextColor, textShadowValue };
}

function attachBubbleShadowDom(bubbleEl, style) {
  if (typeof bubbleEl.attachShadow !== 'function') return;
  try {
    const safeColor = sanitizeCssColor(style.bubbleTextColor, '#000000');
    const safeFont = sanitizeCssFontFamily(style.resolvedFontFamily);
    const safeFontSize = Number.isFinite(Number(style.fontSize)) ? Math.max(6, Math.min(240, Number(style.fontSize))) : 16;
    const safeLineHeight = Number.isFinite(Number(style.lineHeight)) ? Math.max(8, Math.min(320, Number(style.lineHeight))) : 20;
    const safeShadow = typeof style.textShadowValue === 'string' && !/[;{}<>\\]|url\(/i.test(style.textShadowValue)
      ? style.textShadowValue
      : 'none';
    const shadow = bubbleEl.attachShadow({ mode: 'open' });
    const shadowStyle = document.createElement('style');
    shadowStyle.textContent = `
      :host {
        all: initial;
        display: flex !important;
        flex-direction: column !important;
        align-items: center !important;
        justify-content: center !important;
        text-align: center !important;
        color: ${safeColor} !important;
        font-family: ${safeFont} !important;
        font-weight: bold !important;
        font-size: ${safeFontSize}px !important;
        line-height: ${safeLineHeight}px !important;
        text-shadow: ${safeShadow} !important;
        word-break: break-word !important;
        user-select: text !important;
        white-space: pre-line !important;
        pointer-events: auto !important;
        box-sizing: border-box !important;
      }
      ::slotted(*) {
        all: unset;
      }
    `;
    shadow.appendChild(shadowStyle);
    shadow.appendChild(document.createElement('slot'));
  } catch {
    // Fallback to light DOM if attachShadow is unavailable
  }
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
  sanitizeCssColor,
  sanitizeCssFontFamily,
  sanitizeCleanImageSource,
  createCleanBackgroundLayer,
  resolveBubbleOverlayStyle,
  attachBubbleShadowDom,
};
})();
