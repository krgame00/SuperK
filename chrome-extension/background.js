if (typeof importScripts === "function") {
  importScripts("policy.js", "server.js", "background-gemini.js");
}

chrome.runtime.onInstalled?.addListener?.(() => {
  chrome.contextMenus?.create?.({
    id: "superk-translate-image", title: "🪄 แปลภาพมังงะด้วย SuperK", contexts: ["image"]
  });
  chrome.contextMenus?.create?.({
    id: "superk-translate-page", title: "⚡ แปลทั้งหน้าเว็บอัตโนมัติ (>= 500x500px)", contexts: ["page"]
  });
  chrome.contextMenus?.create?.({
    id: "superk-capture-viewport", title: "📸 แคปหน้าจอแปลมังงะ (สำหรับเว็บล็อก Canvas)", contexts: ["page", "image"]
  });
});

const pending = new Set();

// Translation concurrency queue: whole-page translation fires one job per
// image, and unlimited parallel Gemini calls hit 429 Rate Limit. Two at a
// time keeps each request alive without serializing slow pages forever.
const queuedOrActive = new Set();
const translationQueue = [];
let activeTranslations = 0;
const MAX_CONCURRENT_EXTENSION_JOBS = 2;

function enqueueTranslation(tabId, frameId, imageUrl) {
  const key = JSON.stringify([tabId, frameId, imageUrl]);
  if (queuedOrActive.has(key)) return undefined;
  queuedOrActive.add(key);
  let resolveDone;
  const done = new Promise((resolve) => { resolveDone = resolve; });
  translationQueue.push({ tabId, frameId, imageUrl, key, resolveDone });
  void pumpTranslationQueue();
  return done;
}

async function pumpTranslationQueue() {
  while (activeTranslations < MAX_CONCURRENT_EXTENSION_JOBS && translationQueue.length > 0) {
    const job = translationQueue.shift();
    if (!job) continue;
    activeTranslations += 1;
    try {
      await runTranslationFlow(job.tabId, job.frameId, job.imageUrl);
    } catch {
      // runTranslationFlow reports its own failures to the content script
    } finally {
      queuedOrActive.delete(job.key);
      activeTranslations -= 1;
      if (job.resolveDone) job.resolveDone();
      void pumpTranslationQueue();
    }
  }
}

async function runTranslationFlow(tabId, frameId, imageUrl) {
  if (tabId == null || !imageUrl) return;
  const key = JSON.stringify([tabId, frameId, imageUrl]);
  if (pending.has(key)) return;
  pending.add(key);
  const send = message => chrome.tabs.sendMessage(tabId, { ...message, imageUrl }, { frameId });
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo().catch(() => {}), 20000);
  try {
    try { await send({ action: "TRANSLATION_START" }); }
    catch {
      const target = { tabId, frameIds: [frameId] };
      await chrome.scripting.insertCSS({ target, files: ["content.css"] });
      await chrome.scripting.executeScript({ target, files: ["policy.js", "content-ui-helpers.js", "content.js"] });
      await send({ action: "TRANSLATION_START" });
    }
    const image = await fetchImageAsBase64(imageUrl);
    const stored = await loadExtensionSettings({
      translationMode: "server", serverUrl: "http://127.0.0.1:3000",
      apiKey: "", pairingToken: "", cloudAccessToken: "", targetLang: "Thai", sourceLang: "auto",
      modelPreference: "auto", allowPreviewModels: false, cleanMode: "inpainting"
    });
    const synced = stored.translationMode === "direct"
      ? {}
      : await SuperKServer.fetchSettings(
          stored.serverUrl,
          stored.pairingToken,
          stored.cloudAccessToken,
        ).catch(() => ({}));
    const settings = {
      ...stored,
      ...synced,
      pairingToken: stored.pairingToken || "",
      cloudAccessToken: stored.cloudAccessToken || "",
      apiKey: stored.apiKey || "",
      modelPreference: stored.translationMode === "server" && synced.modelPreference
        ? synced.modelPreference
        : (stored.modelPreference || "auto"),
      allowPreviewModels: stored.translationMode === "server" && typeof synced.allowPreviewModels === "boolean"
        ? synced.allowPreviewModels
        : stored.allowPreviewModels === true,
      cleanMode: (!synced.isOfflineFallback && synced.cleanMode) ? synced.cleanMode : (stored.cleanMode || "inpainting"),
    };

    const targetIdentity = SuperKPolicy.createPageTargetIdentity(settings.targetLang);
    if (!targetIdentity) throw new Error("Choose a supported target writing system");
    let cleanImageBase64 = null;
    let cleanJobId = null;
    if (settings.cleanMode === "inpainting" && settings.translationMode !== "direct") {
      try {
        const cleanRes = await SuperKServer.inpaintImage(image, settings);
        cleanImageBase64 = cleanRes.cleanImageBase64;
        cleanJobId = cleanRes.jobId;
      } catch (cleanErr) {
        throw new Error(`Inpainting ล้มเหลว: ${cleanErr.message || 'ไม่สามารถลบข้อความต้นฉบับได้'}`);
      }
    }

    let result;
    if (settings.translationMode === "direct") {
      try {
        // Even Direct mode uses the local SuperK endpoint first so model health,
        // key cooldowns, and Auto ordering share the same server-side policy.
        result = await SuperKServer.translate(image, settings);
      } catch (sharedRouterError) {
        if (sharedRouterError?.code !== "SUPERK_SERVER_UNREACHABLE") {
          throw sharedRouterError;
        }
        console.warn(
          "[SuperK] Shared translation router unreachable; using offline Direct fallback:",
          sharedRouterError,
        );
        result = await SuperKGeminiDirect.translateImageWithGemini(image.base64, settings, image.mimeType);
      }
    } else {
      result = await SuperKServer.translate(image, settings);
    }

    let sourceRevision;
    try { sourceRevision = await SuperKPolicy.originalSourceFingerprint(image.base64); }
    catch {
      await send({action:'TRANSLATION_REVIEW_REQUIRED',payload:{bubbles:result.bubbles,targetIdentity,pageUrl:imageUrl,sourceImage:`data:${image.mimeType};base64,${image.base64}`,cleanUrl:cleanImageBase64,cleanMode:settings.cleanMode,textStyle:settings.textStyle}});
      return;
    }
    result.bubbles = await SuperKPolicy.reviewTranslatedBubbles(result.bubbles, {
      targetLang: targetIdentity.targetId, sourceRevision, repairContamination: true,
      fetchImpl: (url, init) => SuperKServer.reviewRequest(url, init, settings),
    });
    let visual = {
      pageStyle: { isMonochromePage: false, monochromeConfidence: 0 },
      bubbleBackgroundLuminance: {},
      bubbleBackgroundLuminanceSamples: {},
    };
    try {
      if (typeof SuperKServer?.analyzeImageStyle === 'function') {
        visual = await SuperKServer.analyzeImageStyle(
          image.base64,
          image.mimeType,
          result.bubbles,
        );
      }
    } catch (visErr) {
      console.warn('[SuperK] Image style analysis fallback:', visErr);
    }

    const enrichedBubbles = (result.bubbles || []).map((bubble, index) => ({
      ...bubble,
      styleProfile: {
        ...(bubble.styleProfile || {}),
        backgroundLuminance: visual.bubbleBackgroundLuminance?.[index] ?? bubble.styleProfile?.backgroundLuminance,
        backgroundLuminanceSamples: visual.bubbleBackgroundLuminanceSamples?.[index] ?? bubble.styleProfile?.backgroundLuminanceSamples,
        isMonochromePage: visual.pageStyle?.isMonochromePage ?? false,
        monochromeConfidence: visual.pageStyle?.monochromeConfidence ?? 0,
      },
    }));

    const evidence = {bubbles: enrichedBubbles, targetIdentity, sourceRevision};
    if (SuperKPolicy.inspectExtensionOutput(evidence).status !== "eligible") {
      await send({
        action: 'TRANSLATION_REVIEW_REQUIRED',
        payload: {
          ...evidence,
          bubbles: enrichedBubbles,
          pageUrl: imageUrl,
          sourceImage: `data:${image.mimeType};base64,${image.base64}`,
          cleanUrl: cleanImageBase64,
          cleanMode: settings.cleanMode,
          textStyle: settings.textStyle,
          pageStyle: visual.pageStyle,
        }
      });
      return;
    }

    await send({
      action: "TRANSLATION_SUCCESS",
      bubbles: enrichedBubbles,
      targetIdentity, sourceRevision,
      cleanMode: settings.cleanMode,
      cleanImageBase64,
      cleanJobId,
      textStyle: settings.textStyle,
      isOfflineFallback: synced.isOfflineFallback || false,
      pageStyle: visual.pageStyle,
    });
  } catch (error) {
    await send({ action: "TRANSLATION_ERROR", error: error.message || "แปลภาพไม่สำเร็จ" })
      .catch(() => console.warn("[SuperK] Tab unavailable:", error.message));
  } finally {
    clearInterval(keepAlive);
    pending.delete(key);
  }
}

chrome.contextMenus?.onClicked?.addListener?.(async (info, tab) => {
  if (tab?.id == null) return;
  if (info.menuItemId === "superk-translate-image" && info.srcUrl) {
    await enqueueTranslation(tab.id, info.frameId ?? 0, info.srcUrl);
  } else if (info.menuItemId === "superk-translate-page") {
    chrome.tabs.sendMessage(tab.id, { action: "AUTO_TRANSLATE_PAGE" }, { frameId: info.frameId ?? 0 }).catch(() => {});
  } else if (info.menuItemId === "superk-capture-viewport") {
    try {
      if (typeof chrome.tabs?.captureVisibleTab === "function") {
        const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
        if (dataUrl) {
          await enqueueTranslation(tab.id, info.frameId ?? 0, dataUrl);
        }
      }
    } catch (err) {
      console.warn("[SuperK] Viewport capture failed:", err);
    }
  }
});

chrome.runtime.onMessage?.addListener?.(async (message, sender) => {
  if (message.action === "SYNC_PUBLISHED_UPDATES") {
    await checkPublishedUpdates();
  } else if ((message.action === "RETRY_TRANSLATE" || message.action === "TRANSLATE_IMAGE_URL") && sender.tab?.id && message.imageUrl) {
    await enqueueTranslation(sender.tab.id, sender.frameId ?? 0, message.imageUrl);
  } else if (message.action === "CAPTURE_VIEWPORT_TRANSLATE" && (message.tabId || sender.tab?.id)) {
    const targetTabId = message.tabId || sender.tab?.id;
    try {
      if (typeof chrome.tabs?.captureVisibleTab === "function") {
        const dataUrl = await chrome.tabs.captureVisibleTab(sender.tab?.windowId, { format: "png" });
        if (dataUrl) {
          await enqueueTranslation(targetTabId, sender.frameId ?? 0, dataUrl);
        }
      }
    } catch (err) {
      console.warn("[SuperK] Capture viewport failed:", err);
    }
  } else if (message.action === "OPEN_EDITOR" && message.payload) {
    try {
      const stored = await loadExtensionSettings({
        serverUrl: "http://127.0.0.1:3000",
        pairingToken: "",
        cloudAccessToken: "",
      });
      const normalizedBase = SuperKServer.normalizeUrl(stored.serverUrl);
      const appendUrl = `${normalizedBase}/api/extension/workspace/append`;
      const headers = SuperKServer.buildAuthHeaders(stored, { "Content-Type": "application/json" });
      const payload = { ...message.payload };
      if (typeof payload.sourceImage !== "string") {
        const source = await fetchImageAsBase64(payload.pageUrl);
        const actualRevision = await SuperKPolicy.originalSourceFingerprint(source.base64);
        if (payload.sourceRevision && actualRevision !== payload.sourceRevision) throw new Error("ภาพต้นฉบับเปลี่ยนไปหรือไม่ตรงกับคำแปลเดิม เปิดจากไฟล์ต้นฉบับใน SuperK อีกครั้ง");
        payload.sourceImage = `data:${source.mimeType};base64,${source.base64}`;
        payload.sourceRevision = actualRevision;
      }
      const res = await fetch(appendUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      const data = await res.json();
      if (data.editUrl && chrome.tabs?.create) {
        const expectedOrigin = new URL(SuperKServer.normalizeUrl(stored.serverUrl)).origin;
        const parsedEditUrl = new URL(String(data.editUrl));
        if (
          (parsedEditUrl.protocol !== "http:" && parsedEditUrl.protocol !== "https:") ||
          parsedEditUrl.origin !== expectedOrigin
        ) {
          throw new Error("ปฏิเสธ URL เปิดตัวแก้ไขเนื่องจากอยู่นอกขอบเขตเซิร์ฟเวอร์ SuperK");
        }
        await chrome.tabs.create({ url: parsedEditUrl.toString() });
      }
    } catch (err) {
      console.error("[SuperK] Failed to open in editor:", err);
    }
  }
});

const activeOriginRules = new Map(); // origin -> { ruleId: number, refCount: number, ready: Promise<void> }
let nextOriginRuleId = 10000;

function isPrivateOrLoopbackHostname(hostname) {
  const host = String(hostname || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host === "::1" || host === "0:0:0:0:0:0:0:1") {
    return true;
  }
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  if (host.includes(":")) {
    const first = host.split(":")[0];
    if (host === "::" || host.startsWith("::ffff:")) return true;
    if (/^(?:fc|fd)[0-9a-f]{2}$/.test(first)) return true;
    if (/^fe[89ab][0-9a-f]$/.test(first)) return true;
  }
  return false;
}

async function withAntiHotlinkRule(url, taskFn) {
  if (!/^https?:/i.test(url) || !chrome?.declarativeNetRequest?.updateDynamicRules) {
    return await taskFn();
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return await taskFn();
  }
  const origin = parsed.origin;
  const scopedUrlFilter = `${parsed.origin}${parsed.pathname}${parsed.search}`;
  const key = scopedUrlFilter;
  let entry = activeOriginRules.get(key);
  if (!entry) {
    nextOriginRuleId = 10000 + ((nextOriginRuleId - 9999) % 4000);
    const ruleId = nextOriginRuleId;
    const condition = {
      urlFilter: scopedUrlFilter,
      tabIds: [-1],
      resourceTypes: ["xmlhttprequest", "other"],
      ...(chrome?.runtime?.id ? { initiatorDomains: [chrome.runtime.id] } : {}),
    };
    const ready = chrome.declarativeNetRequest
      .updateDynamicRules({
        removeRuleIds: [ruleId],
        addRules: [
          {
            id: ruleId,
            priority: 1,
            action: {
              type: "modifyHeaders",
              requestHeaders: [
                { header: "Referer", operation: "set", value: origin + "/" },
                { header: "Origin", operation: "set", value: origin },
              ],
            },
            condition,
          },
        ],
      })
      .catch(() => {});
    entry = { ruleId, refCount: 0, ready };
    activeOriginRules.set(key, entry);
  }
  entry.refCount += 1;
  await entry.ready;
  try {
    return await taskFn();
  } finally {
    entry.refCount -= 1;
    if (entry.refCount <= 0) {
      activeOriginRules.delete(key);
      await chrome.declarativeNetRequest
        .updateDynamicRules({ removeRuleIds: [entry.ruleId] })
        .catch(() => {});
    }
  }
}

async function fetchImageAsBase64(url) {
  if (!/^(https?:|data:image\/)/i.test(url)) {
    throw new Error("ภาพชนิดนี้ยังไม่รองรับ กรุณาบันทึกภาพแล้วเปิดในเว็บ SuperK");
  }
  if (/^https?:/i.test(url)) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error("URL ภาพไม่ถูกต้อง");
    }
    if (isPrivateOrLoopbackHostname(parsed.hostname)) {
      throw new Error("ปฏิเสธการดึงภาพจากเครือข่ายภายในหรือ localhost");
    }
  }
  return await withAntiHotlinkRule(url, async () => {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error("โหลดภาพไม่ได้ (HTTP " + response.status + ")");
    const blob = await response.blob();
    if (!blob.type.startsWith("image/")) throw new Error("ลิงก์นี้ไม่ได้ส่งไฟล์ภาพกลับมา");
    if (blob.size > 20 * 1024 * 1024) throw new Error("ภาพใหญ่เกิน 20 MB กรุณาย่อภาพก่อน");
    return { base64: await SuperKServer.blobToBase64(blob), mimeType: blob.type };
  });
}


function normalizeServerUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "http://127.0.0.1:3000";
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);
    const pathname = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${pathname}`;
  } catch {
    return trimmed.replace(/\/+$/, "");
  }
}

async function getSyncCursor(normalizedUrl) {
  const storageKey = `superk_sync_cursor_${encodeURIComponent(normalizedUrl)}`;
  try {
    const res = await chrome.storage?.local?.get?.(storageKey);
    if (res && res[storageKey]) {
      return { ...res[storageKey] };
    }
  } catch {
    // fallback
  }
  return {
    serverUrl: normalizedUrl,
    epoch: "",
    seq: 0,
    lastSyncTime: 0,
  };
}

async function saveSyncCursor(normalizedUrl, cursor) {
  const storageKey = `superk_sync_cursor_${encodeURIComponent(normalizedUrl)}`;
  try {
    await chrome.storage?.local?.set?.({ [storageKey]: cursor });
  } catch (e) {
    console.warn("Failed to persist sync cursor:", e);
  }
}

let isSyncInProgress = false;
let syncAuthBackoffUntil = 0;

const EXTENSION_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function pruneTranslationCache(storageKey, now = Date.now()) {
  if (!chrome.storage?.local?.get || !chrome.storage?.local?.remove) return;
  const stored = await chrome.storage.local.get(null);
  const allEntries = Object.entries(stored || {})
    .filter(([key]) => key.startsWith("superk_trans_"));
  const expired = new Set();
  const active = [];
  for (const [key, value] of allEntries) {
    const ts = Number(value?.timestamp) || 0;
    // Apply 7-day TTL only to real epoch-ms timestamps (>= year 2001) so synthetic
    // monotonic sequence numbers in unit tests remain bounded strictly by the 20-page LRU cap.
    if (key !== storageKey && ts >= 1_000_000_000_000 && now - ts > EXTENSION_CACHE_TTL_MS) {
      expired.add(key);
    } else {
      active.push([key, value]);
    }
  }
  active.sort(([leftKey, left], [rightKey, right]) =>
    (Number(left?.timestamp) || 0) - (Number(right?.timestamp) || 0) || leftKey.localeCompare(rightKey));
  const overflow = active.length - 20;
  const evicted = [
    ...expired,
    ...active
      .filter(([key]) => key !== storageKey)
      .slice(0, Math.max(0, overflow))
      .map(([key]) => key),
  ];
  if (evicted.length) await chrome.storage.local.remove(evicted);
}

async function checkPublishedUpdates() {
  if (isSyncInProgress) return [];
  if (Date.now() < syncAuthBackoffUntil) return [];
  isSyncInProgress = true;
  try {
    const stored = await loadExtensionSettings({
      serverUrl: "http://127.0.0.1:3000",
      pairingToken: "",
      cloudAccessToken: "",
    });
    const normalizedUrl = normalizeServerUrl(stored.serverUrl);
    let cursor = await getSyncCursor(normalizedUrl);

    let query = "";
    if (cursor.epoch) {
      query = `sinceSeq=${cursor.seq}&sinceEpoch=${encodeURIComponent(cursor.epoch)}`;
    } else if (cursor.seq > 0) {
      query = `sinceSeq=${cursor.seq}`;
    } else if (cursor.lastSyncTime > 0) {
      query = `since=${cursor.lastSyncTime}`;
    } else {
      query = `since=${Date.now() - 60000}`;
    }

    const url = `${normalizedUrl}/api/extension/publish-back?${query}`;
    const syncHeaders = SuperKServer.buildAuthHeaders(stored);
    const res = await fetch(url, { headers: syncHeaders, signal: AbortSignal.timeout(4000) });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        // Unpaired or expired pairing token: back off for 30s to prevent spamming server logs
        syncAuthBackoffUntil = Date.now() + 30000;
      }
      return [];
    }
    syncAuthBackoffUntil = 0;
    const data = await res.json();

    const serverEpoch = data.epoch;
    if (serverEpoch && cursor.epoch && cursor.epoch !== serverEpoch) {
      console.warn(`Server epoch changed from ${cursor.epoch} to ${serverEpoch}. Resetting sync cursor.`);
      cursor.epoch = serverEpoch;
      cursor.seq = 0;
      cursor.lastSyncTime = 0;
      await saveSyncCursor(normalizedUrl, cursor);
    } else if (serverEpoch && !cursor.epoch) {
      cursor.epoch = serverEpoch;
      await saveSyncCursor(normalizedUrl, cursor);
    }

    if (Array.isArray(data.updates) && data.updates.length > 0) {
      const sortedUpdates = [...data.updates].sort((a, b) => {
        if (a.seq != null && b.seq != null) return a.seq - b.seq;
        return (a.updatedAt || 0) - (b.updatedAt || 0);
      });

      const processedUpdates = [];

      for (const update of sortedUpdates) {
        if (update.seq != null && update.seq <= cursor.seq) {
          continue; // Skip duplicate or already synced publication snapshot
        }

        try {
          if (SuperKPolicy.inspectExtensionOutput(update,true).status !== "eligible") throw new Error("Publication review is unavailable or stale");
          // 1. Update cache in extension local storage
          const storageKey = `superk_trans_${update.pageUrl}`;
          await chrome.storage?.local?.set?.({
            [storageKey]: {
              imageUrl: update.pageUrl,
              bubbles: update.bubbles,
              targetIdentity: update.targetIdentity, sourceRevision: update.sourceRevision, backgroundEvidence: update.backgroundEvidence, backgroundState: update.backgroundState, backgroundRevision: update.backgroundRevision,
              cleanMode: "inpainting",
              cleanImageBase64: update.cleanUrl || null,
              textStyle: update.textStyle,
              timestamp: update.updatedAt || Date.now(),
            },
          });
          await pruneTranslationCache(storageKey);

          // 2. Broadcast to tabs scoped to update.originUrl when tab URLs are available (ML-F12)
          if (chrome.tabs?.query) {
            const tabs = await chrome.tabs.query({});
            let updateOrigin = null;
            if (update.originUrl) {
              try {
                updateOrigin = new URL(update.originUrl).origin;
              } catch {
                updateOrigin = null;
              }
            }
            for (const tab of tabs) {
              if (tab.id == null) continue;
              if (updateOrigin && typeof tab.url === "string" && tab.url) {
                try {
                  if (new URL(tab.url).origin !== updateOrigin) continue;
                } catch {
                  continue;
                }
              }
              chrome.tabs.sendMessage(tab.id, {
                action: "UPDATE_OVERLAY",
                pageUrl: update.pageUrl,
                originUrl: update.originUrl,
                bubbles: update.bubbles,
                targetIdentity: update.targetIdentity, sourceRevision: update.sourceRevision, backgroundEvidence: update.backgroundEvidence, backgroundState: update.backgroundState, backgroundRevision: update.backgroundRevision,
                textStyle: update.textStyle,
                cleanUrl: update.cleanUrl,
              }).catch(() => {});
            }
          }

          // 3. ONLY after step 1 and step 2 complete successfully:
          if (update.seq != null && update.seq > cursor.seq) {
            cursor.seq = update.seq;
          }
          if (update.updatedAt && update.updatedAt > (cursor.lastSyncTime || 0)) {
            cursor.lastSyncTime = update.updatedAt;
          }
          await saveSyncCursor(normalizedUrl, cursor);
          processedUpdates.push(update);
        } catch (itemErr) {
          console.warn("Failed to process publish-back update, keeping cursor at last success:", itemErr);
          break; // Don't advance cursor past failed item; retry next poll
        }
      }
      return processedUpdates;
    }
    return [];
  } catch {
    return [];
  } finally {
    isSyncInProgress = false;
  }
}

if (typeof setInterval === "function") {
  setInterval(checkPublishedUpdates, 3000);
}

if (typeof globalThis !== "undefined") {
  globalThis.normalizeServerUrl = normalizeServerUrl;
  globalThis.getSyncCursor = getSyncCursor;
  globalThis.saveSyncCursor = saveSyncCursor;
  globalThis.checkPublishedUpdates = checkPublishedUpdates;
  globalThis.getSyncAuthBackoffUntil = () => syncAuthBackoffUntil;
  globalThis.resetSyncAuthBackoff = () => { syncAuthBackoffUntil = 0; };
}
