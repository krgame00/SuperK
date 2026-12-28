# SuperK Feature Map

Quick 1-page index of where each SuperK feature lives. Check this file before scanning the repository.

## 1. Workspace Shell & QA Suite
- Controller & prop builders: `hooks/useWorkspaceController.ts`, `lib/workspace/buildWorkspaceLayoutProps.ts`, `lib/workspace/buildWorkspaceModalsProps.ts`
- Viewer & toolbar: `components/workspace/PageViewer.tsx`, `components/workspace/PageViewerSplitStage.tsx`, `components/workspace/PageViewerOverlays.tsx`, `components/workspace/PageFilmstrip.tsx`
- Duplicate image detection: `lib/workspace/duplicateImageDetector.ts`, `hooks/useDuplicatePageManager.ts`, `components/workspace/DuplicatePagesModal.tsx`
- Per-page readiness (4 levels): `lib/workspace/pageReadiness.ts`, `components/workspace/BookReadinessSummaryModal.tsx`
- Settings modal: `components/workspace/SettingsModal.tsx`

## 2. Translation, Gemini Routing & Track 2
- Single & batch orchestrators: `hooks/useTranslation.ts`, `hooks/useTranslationPageRunner.ts`, `hooks/useTranslationCropAndRender.ts`, `hooks/useTranslationPageCaches.ts`, `lib/translation/batchOrchestrator.ts`, `lib/translation/pageRunnerFinalize.ts`, `lib/translation/pageRunnerSlicing.ts`, `lib/translation/pageRunnerEnhancedRetry.ts`
- Live translation API (verified baseline): `src/app/api/translate/route.ts`, `src/app/api/translate/handler.ts`, `src/app/api/translation-review/route.ts`, `lib/server/geminiRequest.ts`, `lib/server/geminiRouteRequest.ts`, `lib/server/geminiDispatch.ts`, `lib/server/translationPromptAndValidation.ts`
- Shared HTTP/server helpers: `lib/server/cleanerConfig.ts`, `lib/server/ephemeralStore.ts`, `lib/server/extensionOrigin.ts`, `lib/server/extensionSettingsStore.ts`, `lib/server/jsonBodyLimit.ts`, `lib/server/pairing.ts`, `lib/http/extractErrorMessage.ts`
- Dynamic catalog router (not on live `/api/translate` image baseline; used by `/api/translation-review` text review and `/api/translate/models`): `lib/server/geminiCatalog.ts`, `lib/server/geminiCatalogDiscovery.ts`, `lib/server/geminiCatalogRouting.ts`
- Model preference & local engines: `lib/translation/modelPreference.ts`, `src/app/api/translate/local-models/route.ts`, `src/app/api/translate/models/route.ts`, `src/app/api/translate/validate-key/route.ts`
- Glossary & Pronoun Matrix: `lib/translation/glossary.ts`, `lib/translation/pronounMatrix.ts`, `components/workspace/settings/SettingsGlossarySection.tsx`, `components/workspace/settings/SettingsPronounMatrixSection.tsx`
- Track 2 (Story Summary & Cross-Page Memory): `lib/storyContextStore.ts`, `src/app/api/story-summary/route.ts`, `components/workspace/settings/SettingsStoryContextSection.tsx`

## 3. Local OCR & Inpainting Backend (`ocr-service/`)
- API & pipeline factory: `ocr-service/app/api.py`, `ocr-service/app/api_helpers.py`, `ocr-service/app/api_schemas.py`, `ocr-service/app/api_tools_routes.py`, `ocr-service/app/schemas.py`, `ocr-service/app/jobs.py`, `ocr-service/app/job_store_io.py`, `ocr-service/app/job_store_restore.py`, `ocr-service/app/job_store_sqlite.py`, `ocr-service/app/pipeline.py`
- Detection & non-text artwork filters: `ocr-service/app/detector.py`, `ocr-service/app/detector_hybrid_stages.py`, `ocr-service/app/detector_postprocess.py`, `ocr-service/app/artwork_silhouette.py`
- Mask refinement & eligibility: `ocr-service/app/mask_refiner.py`, `ocr-service/app/mask_refiner_rescue.py`, `ocr-service/app/solid_symbols.py`, `ocr-service/app/text_eligibility.py`
- Cleaning & verification: `ocr-service/app/stages/batched_cleaner.py`, `ocr-service/app/cleaners/stroke_hints.py`, `ocr-service/app/verifier.py`, `ocr-service/app/residual_probe.py`
- Runtime & speed benchmark: `ocr-service/app/ort_utils.py`, `ocr-service/scripts/benchmark.py`, `ocr-service/scripts/benchmark_speed.py`

## 4. Mask Editor & Remnant Review (Frontend)
- Proxy route & SSRF guard: `src/app/api/clean/[...path]/route.ts`, `src/app/api/clean/[...path]/handler.ts`, `lib/server/cleanerUrlGuard.ts`
- Remote / Google Colab cleaner: `lib/cleaning/cleanerEndpoint.ts`, `components/workspace/settings/SettingsRemoteCleanerCard.tsx`, `components/workspace/ColabMagicConnectHost.tsx`, `notebooks/SuperK_Colab_OCR.ipynb`, `docs/DEPLOY-COLAB.md`
- Mask Editor: `components/cleaning/MaskEditor.tsx`, `components/cleaning/maskEditor/useMaskEditorSubmissions.ts`, `components/cleaning/maskEditor/MaskEditorCanvasStage.tsx`
- Remnant Review Panel: `components/cleaning/RemnantReviewPanel.tsx`, `components/cleaning/RemnantCandidateCard.tsx`, `components/cleaning/RemnantUnverifiedBanner.tsx`
- AI Mask Audit: `lib/cleaning/aiMaskInspector.ts`, `src/app/api/mask-review/route.ts`

## 5. Overlay Rendering, Color Matching & Bubble Layout
- Overlay orchestration: `lib/translationOverlay.ts`, `lib/overlay/preparePageBubbles.ts`, `lib/overlay/mountOverlayBubble.ts`, `lib/overlay/bubbleTextFit.ts`, `lib/overlay/bubbleRenderer.ts`
- Interactions: `lib/overlay/bubbleMove.ts`, `lib/overlay/bubbleResizeHandles.ts`, `lib/overlay/qualityReviewActions.ts`
- Color & B&W style (ADR 0016): `lib/colorMatching/sampleTextColors.ts`, `lib/colorMatching/resolveTextStyle.ts`, `lib/colorMatching/bwContrastModes.ts`, `lib/colorMatching/monochromePage.ts`
- Layout optimizer: `lib/bubbleLayoutOptimizer.ts`, `lib/layout/bubbleGeometry.ts`, `lib/layout/bubbleBoundsFit.ts`, `lib/layout/bubbleCollisionResolver.ts`

## 6. Export & Human Review Gate
- Export hooks & strategies: `hooks/useExportOrchestrator.ts`, `hooks/useExportExecution.ts`, `hooks/useExportReviewGate.ts`, `lib/export/exportStrategies.ts`, `lib/export/pageRenderer.ts`, `lib/export/saveLocation.ts`
- Review gate & modal: `lib/export/reviewGate.ts`, `lib/export/exportReviewCollector.ts`, `components/workspace/WorkspaceExportReviewModal.tsx`

## 7. Persistence & Storage
- IndexedDB project store: `lib/projectStore.ts`, `lib/storage/projectStoreRead.ts`, `lib/storage/projectStoreWrite.ts`
- Disk backup & logs: `src/app/api/system/project-backup/route.ts`, `src/app/api/system/logs/route.ts`, `src/app/api/system/storage/route.ts`, `src/app/api/system/shutdown/route.ts`

## 8. Tauri v2 Desktop App
- Rust host: `src-tauri/src/lib.rs`, `src-tauri/src/main.rs`, `src-tauri/src/services.rs`, `src-tauri/src/secrets.rs`, `src-tauri/src/filesystem.rs`
- Config & capabilities: `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/capabilities/default.json`
- Frontend bridge: `lib/desktop/tauriBridge.ts`, `tests/desktop/tauriBridge.test.ts`

## 9. Cloud Security & Chrome Extension
- Next.js 16 cloud auth proxy: `src/proxy.ts`, `lib/server/localRequest.ts`, `tests/server/cloudModeSecurity.test.ts`
- Extension API routes: `src/app/api/extension/pair/route.ts`, `src/app/api/extension/settings/route.ts` (`handler.ts`), `src/app/api/extension/workspace/append/route.ts` (`handler.ts`), `src/app/api/extension/publish-back/route.ts` (`handler.ts`)
- Chrome extension: `chrome-extension/manifest.json`, `chrome-extension/popup.html`, `chrome-extension/popup.js`, `chrome-extension/server.js`, `chrome-extension/background.js`, `chrome-extension/content.js`, `chrome-extension/policy.js`, `scripts/package-chrome-extension.mjs`

## Verification Commands
- Frontend unit tests: `npx vitest run --root . --maxWorkers=4`
- Typecheck & lint: `npm run typecheck` and `npx eslint --max-warnings=0 <files>`
- Backend tests & lint (from `ocr-service/`): `.\.venv\Scripts\ruff.exe check app tests` and `.\.venv\Scripts\python.exe -m pytest -q`
- OCR speed benchmark (from `ocr-service/`): `.\.venv\Scripts\python.exe scripts\benchmark_speed.py --label <tag> --limit 5`
- Desktop Rust tests: `cargo test --manifest-path src-tauri\Cargo.toml`
- Desktop release build: `npm run tauri:build`
