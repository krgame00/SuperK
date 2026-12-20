# SuperK Manga Translator — Project Engineering Rules

## Working Notes & Verification
- Check `docs/FEATURE-MAP.md` first to locate files by feature before scanning the repository.
- Read `docs/AI-WORKING-NOTES.md` before changing translation, Gemini routing, OCR/masking, overlay persistence, or desktop behavior.
- Always record tested changes in `docs/AI-WORKING-NOTES.md` using a clear status (`VERIFIED WORKING`, `KNOWN REGRESSION`, `EXPERIMENTAL`, `PAUSED`) with concrete verification evidence (test output, benchmark, or live run).
- Real user workloads outrank mock-only tests. Never discard or reset unrelated in-progress work.

## Active Platforms
- **Web App (Next.js 16) + Vercel Cloud Mode**: ACTIVE.
- **Desktop App (Tauri v2 in `src-tauri/`)**: ACTIVE. Legacy Electron/NSIS packaging is deprecated.
- **Local OCR Service (`ocr-service/`)**: Keep `.venv` on `onnxruntime-directml==1.24.4` and `protobuf==3.20.3` on Windows.

## Gemini Translation Routing Baseline
- The fixed `requestGemini()` path is `VERIFIED WORKING` and is the production baseline.
- Do not replace `requestGemini()` with the experimental dynamic catalog (`executeGeminiTranslation()`) on the live path without passing real manga image workloads.
- User-supplied API keys take precedence over server `GEMINI_API_KEY`. Never log raw keys or place them in URLs.

## Masking & Overlay Invariants
- Only approved/selected masks authorize final text removal; deleting a mask must restore original artwork.
- Bubble move/resize/rotation state persists in `TranslatedBubble.layoutAdjustment` (IndexedDB).
- Authentic Monochrome Manga Text Style (ADR 0016): pure black text without shadow on white speech balloons on confirmed monochrome pages.
