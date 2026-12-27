(() => {
if (globalThis.__superKLoaded) return;
globalThis.__superKLoaded = true;

const {
  findImageElement,
  createLoadingScrim,
  removeExistingLoadingScrim,
  fitTextInBubble,
  showErrorBadge,
  showToast,
  removeExistingBadge,
  makeDraggable,
  hashCode,
  sanitizeCssColor,
  sanitizeCssFontFamily,
  createCleanBackgroundLayer,
  resolveBubbleOverlayStyle,
  attachBubbleShadowDom,
} = globalThis.SuperKContentHelpers;

// SuperK Manga Translator - Content Script

let activeOverlays = new Map(); // Key: imgUrl or imgElement
const MAX_CACHED_PAGES = 20;

function persistOverlay(storageKey, entry, evidence) {
  if (typeof chrome === 'undefined' || !chrome?.storage?.local?.set) return;
  const persistedEvidence = { ...(evidence || {}) };
  delete persistedEvidence.sourceImage;
  delete persistedEvidence.cleanUrl;
  const value = { ...persistedEvidence, ...entry };
  chrome.storage.local.set({ [storageKey]: value }).then(async () => {
    if (!chrome.storage.local.get || !chrome.storage.local.remove) return;
    const stored = await chrome.storage.local.get(null);
    const pageEntries = Object.entries(stored || {})
      .filter(([key]) => key.startsWith('superk_trans_'))
      .sort(([leftKey, left], [rightKey, right]) =>
        (Number(left?.timestamp) || 0) - (Number(right?.timestamp) || 0) || leftKey.localeCompare(rightKey));
    const overflow = pageEntries.length - MAX_CACHED_PAGES;
    const evicted = pageEntries.filter(([key]) => key !== storageKey)
      .slice(0, Math.max(0, overflow))
      .map(([key]) => key);
    if (evicted.length) await chrome.storage.local.remove(evicted);
  }).catch(() => {});
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "TRANSLATION_START") {
    handleTranslationStart(message.imageUrl);
  } else if (message.action === "TRANSLATION_SUCCESS") {
    handleTranslationSuccess(
      message.imageUrl,
      message.bubbles,
      message.cleanMode,
      message.cleanImageBase64,
      message.textStyle,
      message.pageStyle, message
    );
  } else if (message.action === "TRANSLATION_REVIEW_REQUIRED") {
    const payload = message.payload || {};
    const bubbles = payload.bubbles || [];
    const inspection = globalThis.SuperKPolicy?.inspectExtensionOutput
      ? SuperKPolicy.inspectExtensionOutput({ ...payload, bubbles })
      : { status: 'eligible' };
    const isScriptBlocked =
      payload.eligibility?.scriptStatus === 'blocked' ||
      Boolean(inspection?.reasons?.includes('script-violation')) ||
      (Array.isArray(inspection?.pointIssues) && inspection.pointIssues.length > 0);
    if (bubbles.length > 0 && !isScriptBlocked) {
      removeExistingLoadingScrim(message.imageUrl || payload.pageUrl);
      const img = findImageElement(message.imageUrl || payload.pageUrl);
      if (img) removeExistingBadge(img);
      renderTranslationOverlay(
        message.imageUrl || payload.pageUrl,
        bubbles,
        payload.cleanMode || 'inpainting',
        payload.cleanUrl || null,
        payload.textStyle,
        payload.pageStyle,
        payload
      );
    } else {
      handleTranslationError(message.imageUrl,'ตรวจจากต้นฉบับใน SuperK ก่อนอ่านคำแปล');
      const badge=document.getElementById(`superk-badge-${hashCode(message.imageUrl)}`);
      if (badge) {
        const button=document.createElement('button');button.textContent='ตรวจจากต้นฉบับใน SuperK';
        button.onclick=()=>chrome.runtime.sendMessage({action:'OPEN_EDITOR',payload:{...message.payload,originUrl:window.location.href}});
        badge.append(button);
      }
    }
  } else if (message.action === "TRANSLATION_ERROR") {
    handleTranslationError(message.imageUrl, message.error);
  } else if (message.action === "UPDATE_OVERLAY" && message.pageUrl) {
    handlePublishedUpdate(
      message.pageUrl,
      message.bubbles,
      message.cleanUrl,
      message.textStyle, message
    );
  } else if (message.action === "AUTO_TRANSLATE_PAGE") {
    const count = scanAndTranslateEligibleImages(message.minSize || 500);
    if (typeof sendResponse === "function") sendResponse({ count });
  }
});

function scanAndTranslateEligibleImages(minSize = 500) {
  const images = Array.from(document.querySelectorAll("img"));
  let triggered = 0;
  for (const img of images) {
    const src = img.src || img.currentSrc;
    if (!src || activeOverlays.has(src)) continue;
    const rect = img.getBoundingClientRect();
    const w = Math.max(img.naturalWidth || 0, rect.width || 0);
    const h = Math.max(img.naturalHeight || 0, rect.height || 0);
    // Only translate manga panels >= 500x500px, skipping icons and banners
    if (w >= minSize && h >= minSize) {
      triggered++;
      if (typeof chrome !== "undefined" && chrome?.runtime?.sendMessage) {
        chrome.runtime.sendMessage({ action: "TRANSLATE_IMAGE_URL", imageUrl: src });
      }
    }
  }

  // Blueprint 1.2: Scan Canvas elements for WebGL / Canvas manga readers (BookWalker, etc.)
  const canvases = Array.from(document.querySelectorAll("canvas"));
  for (const cvs of canvases) {
    const rect = cvs.getBoundingClientRect();
    const w = Math.max(cvs.width || 0, rect.width || 0);
    const h = Math.max(cvs.height || 0, rect.height || 0);
    if (w >= minSize && h >= minSize) {
      const cvsKey = `canvas_${Math.round(rect.top)}_${Math.round(rect.left)}_${w}x${h}`;
      if (activeOverlays.has(cvsKey)) continue;
      try {
        const dataUrl = cvs.toDataURL("image/png");
        if (dataUrl && dataUrl.length > 200) {
          triggered++;
          activeOverlays.set(cvsKey, true);
          if (typeof chrome !== "undefined" && chrome?.runtime?.sendMessage) {
            chrome.runtime.sendMessage({ action: "TRANSLATE_IMAGE_URL", imageUrl: dataUrl });
          }
        }
      } catch {
        // Tainted canvas or cross-origin security
      }
    }
  }

  return triggered;
}

function handleTranslationStart(imageUrl) {
  const img = findImageElement(imageUrl);
  if (!img) return;

  removeExistingBadge(img);
  removeExistingLoadingScrim(imageUrl);
  createLoadingScrim(img, imageUrl);
}

// 2. Handle Translation Success (Render Text Overlay)
function handleTranslationSuccess(imageUrl, bubbles, cleanMode, cleanImageBase64, textStyle, pageStyle, evidence) {
  const output = globalThis.SuperKPolicy?.inspectExtensionOutput ? SuperKPolicy.inspectExtensionOutput({...evidence,bubbles}) : { status: 'eligible' };
  if (output && output.status !== "eligible") {
    if (output.reasons?.includes("script-violation") || output.pointIssues?.length > 0) {
      handleTranslationError(imageUrl,"Saved translation needs current source-backed review in SuperK"); return;
    }
  }
  renderTranslationOverlay(imageUrl, bubbles, cleanMode, cleanImageBase64, textStyle, pageStyle, evidence);
}

function renderTranslationOverlay(imageUrl, bubbles, cleanMode, cleanImageBase64, textStyle, pageStyle, evidence) {
  const img = findImageElement(imageUrl);
  if (!img) return;

  removeExistingBadge(img);
  removeExistingLoadingScrim(imageUrl);

  if (!bubbles || bubbles.length === 0) {
    showErrorBadge(img, "ไม่พบข้อความในภาพนี้");
    return;
  }

  // Remove any previous overlay for this image
  const oldOverlay = document.querySelector(`.superk-overlay-container[data-superk-for="${hashCode(imageUrl)}"]`);
  if (oldOverlay) oldOverlay.remove();

  // Get actual rendered position and size of the image on screen
  const imgRect = img.getBoundingClientRect();
  const scrollX = window.scrollX || window.pageXOffset;
  const scrollY = window.scrollY || window.pageYOffset;

  // Create overlay container that exactly matches image position using absolute positioning in the document
  const safeContainerFont = sanitizeCssFontFamily
    ? sanitizeCssFontFamily(textStyle?.fontFamily)
    : "'Itim', 'FC Subject', sans-serif";
  const overlayContainer = document.createElement('div');
  overlayContainer.className = 'superk-overlay-container';
  overlayContainer.dataset.superkFor = hashCode(imageUrl);
  overlayContainer.style.position = 'absolute';
  overlayContainer.style.top = `${imgRect.top + scrollY}px`;
  overlayContainer.style.left = `${imgRect.left + scrollX}px`;
  overlayContainer.style.width = `${imgRect.width}px`;
  overlayContainer.style.height = `${imgRect.height}px`;
  overlayContainer.style.pointerEvents = 'none';
  overlayContainer.style.zIndex = '99999';
  overlayContainer.style.fontFamily = safeContainerFont;
  overlayContainer.style.overflow = 'hidden';

  const layer = document.createElement('div');
  layer.style.cssText = `position:absolute;top:0;left:0;width:${imgRect.width}px;height:${imgRect.height}px;transform-origin:top left;pointer-events:none`;
  overlayContainer.appendChild(layer);

  // Calculate actual rendered image dimensions in case of object-fit: contain
  const objectFit = window.getComputedStyle(img).objectFit;
  let renderW = imgRect.width;
  let renderH = imgRect.height;
  let offsetX = 0;
  let offsetY = 0;

  if (img.naturalWidth && img.naturalHeight && (objectFit === 'contain' || objectFit === 'scale-down')) {
    const imgRatio = img.naturalWidth / img.naturalHeight;
    const boxRatio = imgRect.width / imgRect.height;
    if (imgRatio > boxRatio) {
      renderW = imgRect.width;
      renderH = imgRect.width / imgRatio;
      offsetY = (imgRect.height - renderH) / 2;
    } else {
      renderH = imgRect.height;
      renderW = imgRect.height * imgRatio;
      offsetX = (imgRect.width - renderW) / 2;
    }
  }

  // 1. Inpainting clean background or legacy white mask canvas
  const cleanLayer = createCleanBackgroundLayer(
    bubbles,
    cleanMode,
    cleanImageBase64,
    objectFit,
    imgRect,
    renderW,
    renderH,
    offsetX,
    offsetY,
  );
  if (cleanLayer) layer.appendChild(cleanLayer);

  const textColor = sanitizeCssColor ? sanitizeCssColor(textStyle?.textColor, '#000000') : (textStyle?.textColor || '#000000');
  const textOutline = sanitizeCssColor ? sanitizeCssColor(textStyle?.textOutline, '#FFFFFF') : (textStyle?.textOutline || '#FFFFFF');
  const fontFamily = safeContainerFont;
  const fontSizeMultiplier = Number.isFinite(Number(textStyle?.fontSizeMultiplier)) && Number(textStyle?.fontSizeMultiplier) > 0
    ? Number(textStyle.fontSizeMultiplier)
    : 1.0;

  // 2. Render Thai text bubbles on top of the clean canvas
  bubbles.forEach((b) => {
    const displayedText = SuperKPolicy.extensionDisplayedText(b);
    if (b.deleted || !displayedText || !b.box || b.box.length !== 4) return;
    
    let rawYmin = Math.min(b.box[0], b.box[2]);
    let rawXmin = Math.min(b.box[1], b.box[3]);
    let rawYmax = Math.max(b.box[0], b.box[2]);
    let rawXmax = Math.max(b.box[1], b.box[3]);

    const origW = ((rawXmax - rawXmin) / 1000) * renderW;
    const origH = ((rawYmax - rawYmin) / 1000) * renderH;
    const origX = offsetX + (rawXmin / 1000) * renderW;
    const origY = offsetY + (rawYmin / 1000) * renderH;

    let fit = fitTextInBubble(displayedText, origW, origH, fontFamily, fontSizeMultiplier);
    const snapshot = b.layoutSnapshot || b.layoutAdjustment?.layoutSnapshot;
    const hasSnapshot = snapshot?.text === displayedText && snapshot.fontFamily === fontFamily && snapshot.globalMult === fontSizeMultiplier && snapshot.bubbleMult === (b.fontSizeMultiplier || 1) && (!b.layoutAdjustment || (b.layoutAdjustment.bw === snapshot.frameWidthPx && b.layoutAdjustment.bh === snapshot.frameHeightPx)) && Array.isArray(snapshot.lines) && snapshot.lines.length > 0 && snapshot.lines.length <= 400 && snapshot.lines.every(line => typeof line === 'string') && snapshot.lines.join('').replace(/\s/g, '') === displayedText.replace(/\s/g, '') &&
      [snapshot.fontSizePx,snapshot.lineHeightPx,snapshot.frameWidthPx,snapshot.frameHeightPx].every(n=>typeof n==='number' && Number.isFinite(n) && n>0);
    if (hasSnapshot) {
      const scale = origW / snapshot.frameWidthPx;
      fit = {fontSize:snapshot.fontSizePx * scale,lineHeight:snapshot.lineHeightPx * scale,lines:snapshot.lines};
    }
    const { bubbleTextColor, textShadowValue } = resolveBubbleOverlayStyle(
      b,
      pageStyle,
      textColor,
      textOutline,
    );
    const resolvedFontFamily = sanitizeCssFontFamily
      ? sanitizeCssFontFamily(hasSnapshot ? snapshot.fontFamily : fontFamily, fontFamily)
      : (hasSnapshot ? snapshot.fontFamily : fontFamily);

    const bubbleEl = document.createElement('div');
    bubbleEl.className = 'superk-text-bubble';
    bubbleEl.style.position = 'absolute';
    bubbleEl.style.top = `${origY.toFixed(0)}px`;
    bubbleEl.style.left = `${origX.toFixed(0)}px`;
    bubbleEl.style.width = `${origW.toFixed(0)}px`;
    bubbleEl.style.minHeight = `${origH.toFixed(0)}px`;
    bubbleEl.style.display = 'flex';
    bubbleEl.style.flexDirection = 'column';
    bubbleEl.style.alignItems = 'center';
    bubbleEl.style.justifyContent = 'center';
    bubbleEl.style.textAlign = 'center';
    bubbleEl.style.pointerEvents = 'auto';
    bubbleEl.style.cursor = 'move';
    bubbleEl.style.color = bubbleTextColor;
    bubbleEl.style.fontFamily = resolvedFontFamily;
    bubbleEl.style.fontWeight = 'bold';
    bubbleEl.style.fontSize = `${fit.fontSize}px`;
    bubbleEl.style.lineHeight = `${fit.lineHeight}px`;
    bubbleEl.style.padding = '0';
    bubbleEl.style.background = 'transparent';
    bubbleEl.style.border = 'none';
    bubbleEl.style.boxShadow = 'none';
    bubbleEl.style.textShadow = textShadowValue;
    bubbleEl.style.userSelect = 'text';
    bubbleEl.style.wordBreak = 'break-word';
    bubbleEl.style.zIndex = '2';

    bubbleEl.textContent = fit.lines.join('\n');
    bubbleEl.contentEditable = "false";

    // Blueprint 1.4: Insulate text bubble styles from host website CSS via Shadow DOM
    attachBubbleShadowDom(bubbleEl, {
      bubbleTextColor,
      resolvedFontFamily,
      fontSize: fit.fontSize,
      lineHeight: fit.lineHeight,
      textShadowValue,
    });

    if (!hasSnapshot || !document.fonts?.check?.(`bold ${fit.fontSize}px ${snapshot.fontFamily}`)) bubbleEl.dataset.sourceSizeStatus = "fallback";
    else bubbleEl.dataset.sourceSizeStatus = "resolved-layout";
    if (bubbleEl.dataset.sourceSizeStatus === "fallback") bubbleEl.title = "ยังเทียบขนาดต้นฉบับไม่ได้ — เปิดใน SuperK เพื่อตรวจรูปแบบตัวอักษร";

    // Enable simple drag to reposition
    makeDraggable(bubbleEl);

    layer.appendChild(bubbleEl);
  });

  // Floating Control Bar
  const controlBar = document.createElement('div');
  controlBar.className = 'superk-control-bar';
  controlBar.innerHTML = `
    <button class="superk-ctrl-btn" data-action="toggle" title="สลับดูภาพต้นฉบับ">✨ ดูต้นฉบับ</button>
    <button class="superk-ctrl-btn" data-action="open-editor" title="เปิดแก้ไขใน SuperK Editor">✏️ เปิดใน SuperK</button>
    <button class="superk-ctrl-btn" data-action="retranslate" title="แปลภาพนี้ใหม่">🔄 แปลใหม่</button>
    <button class="superk-ctrl-btn" data-action="delete" title="ลบคำแปลออกจากเครื่อง">🗑️ ลบคำแปล</button>
    <button class="superk-ctrl-btn" data-action="close" title="ปิด overlay">✕</button>
  `;

  let showingOriginal = false;

  controlBar.querySelector('[data-action="toggle"]').onclick = (e) => {
    e.stopPropagation();
    showingOriginal = !showingOriginal;
    const btn = controlBar.querySelector('[data-action="toggle"]');
    layer.style.visibility = showingOriginal ? 'hidden' : 'visible';
    if (showingOriginal) {
      btn.innerHTML = '👁️ ดูคำแปล';
    } else {
      btn.innerHTML = '✨ ดูต้นฉบับ';
    }
  };

  const openEditorBtn = controlBar.querySelector('[data-action="open-editor"]');
  if (openEditorBtn) {
    openEditorBtn.onclick = (e) => {
      e.stopPropagation();
      if (typeof chrome !== 'undefined' && chrome?.runtime?.sendMessage) {
        chrome.runtime.sendMessage({
          action: 'OPEN_EDITOR',
          payload: {
            ...evidence,
            pageUrl: imageUrl,
            cleanUrl: cleanImageBase64,
            bubbles,
            originUrl: window.location.href,
          }
        });
      }
    };
  }

  const storageKey = `superk_trans_${imageUrl}`;
  controlBar.querySelector('[data-action="retranslate"]').onclick = (e) => {
    e.stopPropagation();
    if (typeof chrome !== 'undefined' && chrome?.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ action: 'RETRY_TRANSLATE', imageUrl });
    }
  };

  controlBar.querySelector('[data-action="delete"]').onclick = (e) => {
    e.stopPropagation();
    if (typeof chrome !== 'undefined' && chrome?.storage?.local?.remove) {
      chrome.storage.local.remove(storageKey).catch(() => {});
    }
    cleanup();
  };

  // Persist translation overlay in extension local storage
  if (typeof chrome !== 'undefined' && chrome?.storage?.local?.set) {
    persistOverlay(storageKey, {
        imageUrl,
        bubbles,
        cleanMode,
        cleanImageBase64,
        textStyle,
        pageStyle,
        timestamp: Date.now(),
      }, evidence);
  }

  const baseW = imgRect.width;
  const baseH = imgRect.height;
  const updatePosition = () => {
    const newRect = img.getBoundingClientRect();
    const win = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null);
    const newScrollX = win ? (win.scrollX || win.pageXOffset || 0) : 0;
    const newScrollY = win ? (win.scrollY || win.pageYOffset || 0) : 0;
    overlayContainer.style.top = `${newRect.top + newScrollY}px`;
    overlayContainer.style.left = `${newRect.left + newScrollX}px`;
    overlayContainer.style.width = `${newRect.width}px`;
    overlayContainer.style.height = `${newRect.height}px`;

    if (baseW > 0 && baseH > 0) {
      const scaleX = newRect.width / baseW;
      const scaleY = newRect.height / baseH;
      layer.style.transform = `scale(${scaleX}, ${scaleY})`;
    }
  };

  // Track only the target image: a ResizeObserver for box changes and a
  // narrow attribute observer for src swaps — never the whole document
  // (a document-wide observer forced layout on every host-page mutation).
  const resizeObserver = new ResizeObserver(updatePosition);
  resizeObserver.observe(img);
  const srcObserver = new MutationObserver(updatePosition);
  srcObserver.observe(img, { attributes: true, attributeFilter: ['src'] });
  window.addEventListener('scroll', updatePosition, { passive: true });

  const cleanup = () => {
    window.removeEventListener('resize', updatePosition);
    window.removeEventListener('scroll', updatePosition);
    resizeObserver.disconnect();
    srcObserver.disconnect();
    overlayContainer.remove();
    activeOverlays.delete(imageUrl);
  };
  activeOverlays.set(imageUrl, cleanup);

  controlBar.querySelector('[data-action="close"]').onclick = (e) => {
    e.stopPropagation();
    cleanup();
  };

  overlayContainer.appendChild(controlBar);

  // Append to document.body (not the image wrapper) for reliable positioning
  document.body.appendChild(overlayContainer);

  window.addEventListener('resize', updatePosition);

  // Overlays live as long as the reader stays on this page — cleanup happens
  // on SPA navigation, manual close, or tab close, never on a fixed timer.

  // Success Toast
  showToast(img, "✨ แปลเสร็จเรียบร้อย!");
}

// 3. Handle Translation Error
function handleTranslationError(imageUrl, errorMsg) {
  const img = findImageElement(imageUrl);
  if (!img) return;

  removeExistingBadge(img);
  removeExistingLoadingScrim(imageUrl);
  showErrorBadge(img, errorMsg);
}

// 4. Handle Published Update from SuperK Editor
function handlePublishedUpdate(pageUrl, bubbles, cleanUrl, textStyle, evidence) {
  if (!globalThis.SuperKPolicy || SuperKPolicy.inspectExtensionOutput({...evidence,bubbles},true).status !== "eligible") { handleTranslationError(pageUrl,"Publication needs current review"); return; }
  const img = findImageElement(pageUrl);
  if (!img) return;

  const cleanup = activeOverlays.get(pageUrl);
  if (cleanup) cleanup();

  handleTranslationSuccess(
    pageUrl,
    bubbles,
    "inpainting",
    cleanUrl || null,
    textStyle, undefined, evidence
  );

  showToast(img, "✨ อัปเดตคำแปลจาก SuperK เรียบร้อยแล้ว!");
}

// Helper: Show Error Badge
function restoreSavedTranslationForImg(img) {
  if (typeof chrome === 'undefined' || !chrome?.storage?.local?.get) return;
  const src = img.src || img.currentSrc;
  if (!src || src.startsWith('data:') || activeOverlays.has(src)) return;
  const key = `superk_trans_${src}`;
  chrome.storage.local.get(key).then(res => {
    const saved = res?.[key];
    if (saved && saved.bubbles && !activeOverlays.has(src)) {
      handleTranslationSuccess(
        saved.imageUrl,
        saved.bubbles,
        saved.cleanMode,
        saved.cleanImageBase64,
        saved.textStyle,
        saved.pageStyle, saved
      );
    }
  }).catch(() => {});
}

const lazyRestoreObserver = typeof IntersectionObserver !== 'undefined'
  ? new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && entry.target && entry.target.tagName === 'IMG') {
          restoreSavedTranslationForImg(entry.target);
        }
      });
    }, { rootMargin: '400px 0px' })
  : null;

function restoreSavedTranslations() {
  if (typeof chrome === 'undefined' || !chrome?.storage?.local?.get) return;
  const images = Array.from(document.querySelectorAll('img'));
  images.forEach(img => {
    if (lazyRestoreObserver) {
      lazyRestoreObserver.observe(img);
    } else {
      restoreSavedTranslationForImg(img);
    }
  });
}

if (typeof document !== 'undefined') {
  const syncPublishedUpdates = () => {
    if (typeof chrome !== 'undefined' && chrome?.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ action: 'SYNC_PUBLISHED_UPDATES' });
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncPublishedUpdates();
  });
  if (typeof window !== 'undefined') window.addEventListener('focus', syncPublishedUpdates);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(restoreSavedTranslations, 300));
  } else {
    setTimeout(restoreSavedTranslations, 100);
  }
}

// SPA navigation watcher: overlays belong to the page they were translated
// for. When the reading site swaps pages without a reload, clean the old
// page's overlays and restore any saved translations for the new one.
let superkActivePageUrl = window.location.href;
setInterval(() => {
  if (window.location.href === superkActivePageUrl) return;
  superkActivePageUrl = window.location.href;
  for (const cleanup of Array.from(activeOverlays.values())) {
    cleanup();
  }
  setTimeout(restoreSavedTranslations, 100);
}, 1500);

})();
