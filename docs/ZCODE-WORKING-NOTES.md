# ZCode Working Notes — SuperK / Manga Translator

<!-- session-index:auto:start -->
## 📇 ดัชนีแชตอัตโนมัติ (Stop hook — ห้ามแก้มือ)

อัปเดตอัตโนมัติจากฐานข้อมูล ZCode ทุกครั้งที่ AI ตอบจบรอบ (ใหม่→เก่า, สูงสุด 120 รายการ) — แชตไหนหายจาก UI ให้ยก session id ในรายการนี้ให้ AI เพื่อกู้คืนเนื้อหาเต็มจากฐานข้อมูล

- 6 ธ.ค. 21:20 · `0940a975` · "ระบบของผมมีอะไรที่ไม่ดีบ้าง" · interrupted
- 29 พ.ย. 19:30 · `d71f1811` · "ไปแก้ต่อหน่อยครับ แต่ห้ามดูภาพเดิม" · ✅ · ↳ "ทำต่อ Wave 1 [$poteto-mode](F:\\Projects\\manga-translator\\.agents\\skills\\poteto-mode\\SKILL.md)"
- 28 พ.ย. 00:32 · `d1a85620` · "บีบอัดขนาดไฟล์วิดีโอ VALORANT" · ✅ · ↳ "https://youtu.be/eSEgL5c8Z2o ตั้นแบบครับที่ผมอยากได้"
- 17 พ.ย. 22:31 · `2b8116b8` · "ทำต่อหน่อย" · ⚠️ · ↳ "ระบบตรวจ ai locel มันยังจับได้ไม่หมด และยังมีรอยจุดๆๆๆ เราพอจะแก้ได้ไหม [$pstack-poteto-mode](C:\\Users\\PC\\.zcode\\skills\\pstack-poteto-…"
- 15 พ.ย. 01:40 · `2b7e562b` · "ทำให้ระบบตรวจดีขึ้นอีกได้ไหมครับ ยังจับได้ไม่ครบ" · ⚠️
- 15 พ.ย. 01:03 · `be1b25f1` · "superk-ui-redesign-proto Project Session" · ⚠️ · ↳ "เราทำให้ระบบตรวจมันจับให้ได้หมดเลยได้ไหม พอมีวิธีไหม"
- 12 พ.ย. 00:59 · `b57e3326` · "ออกแบบ UI ใหม่ Pstack Poteto Mode" · ⚠️ · ↳ "ไม่ มีแบบที่ทำไว้ก่อนหน้าอะ เอามาดูหน่อย ไม่ใช่ทำใหม่"
- 12 พ.ย. 00:22 · `f53b0831` · "ตั้งค่าแชตให้อ่าน ZCODE-WORKING-NOTES.md" · ⚠️ · ↳ "ยังทำได้ไหม"
- 12 พ.ย. 00:03 · `ca3c6f63` · ""F:\Projects\superk-ui-redesign-proto" ไปเปลี่ยนรูปก่อนอ่าน" · ⚠️ · ↳ ""F:\Projects\superk-ui-redesign-proto" ไปเปลี่ยนรูปก่อนอ่าน"
- 11 พ.ย. 22:21 · `08404601` · "ติดตั้งโปรเจกต์ rea จาก GitHub" · ⚠️ · ↳ "เราลองออกแบบ ui ใหม่ทั้งหมดมาให้ผมดูหน่อย [$pstack-poteto-mode](C:\\Users\\PC\\.zcode\\skills\\pstack-poteto-mode\\SKILL.md)"
- 11 พ.ย. 22:08 · `b420e24c` · "rea ใช้ได้ยัง" · ✅ · ↳ "ต่อ"
- 11 พ.ย. 00:53 · `f7ef473c` · "แชตผมหายอะ" · ✅ · ↳ "com oush"
- 7 พ.ย. 00:15 · `d62433fd` · "เปิด Fast Startup แก้ Windows Defender สแกน 4.8GB ทุกครั้ง" · ✅ · ↳ "ok"
- 4 พ.ย. 01:39 · `f7c2c32c` · "แก้ระบบแปลจับข้อความไม่หมด (pstack-poteto-mode)" · ✅ · ↳ "com push"
- 31 ต.ค. 00:22 · `dd65c0e3` · "GLM-5.3-Flash Empty Response Error" · ✅ · ↳ "เป็นไงบ้าง"
- 31 ต.ค. 00:21 · `c53b6e6f` · "มันแปลได้ไม่ครบ เราจะแก้ได้ยังไงหรอ กดแปลใหม่อีกรอบก็แล้ว" · ✅ · ↳ "next.js มีอัพเดตไหม"
- 30 ต.ค. 23:25 · `6dc85d7a` · "มันแปลได้ไม่ครบ เราจะแก้ได้ยังไงหรอ กดแปลใหม่อีกรอบก็แล้ว" · ⚠️ · ↳ "มันแปลได้ไม่ครบ เราจะแก้ได้ยังไงหรอ กดแปลใหม่อีกรอบก็แล้ว"
- 29 ต.ค. 23:33 · `a2b81cc1` · "แปลแล้วมีข้อความเดิมซ้ำกัน เราจะแก้ยังไง" · ⚠️ · ↳ "The model returned no content (often caused by captcha not completed, an expired token, or plan issues). Send again and captcha verificatio…"
- 29 ต.ค. 23:32 · `4ff45742` · "เทสๆ" · ⚠️ · ↳ "เราช่วยไปดูงานคลีนและช่วยปรับให้มันไม่ไปจับเส้นตัวละครได้ไหม เอางานล่าสุดที่ผมทำค้างไว้นะ Worked for 1m 18s Thought · a few seconds รับทราบ…"
- 27 ต.ค. 22:55 · `461c0b5e` · "[$pstack-poteto-mode](C:\\Users\\PC\\.zcode\\skills\\psta..." · ⚠️ · ↳ "[$pstack-poteto-mode](C:\\Users\\PC\\.zcode\\skills\\pstack-poteto-mode\\SKILL.md)"
- 27 ต.ค. 22:49 · `f8d5072f` · "[$pstack-poteto-mode](C:\\Users\\PC\\.zcode\\skills\\psta..." · ⚠️ · ↳ "[$pstack-poteto-mode](C:\\Users\\PC\\.zcode\\skills\\pstack-poteto-mode\\SKILL.md)"
- 3 ต.ค. 01:20 · `b3119b06` · "ช่วยรีวิวระบบของผมทั้งหมดหน่อย" · — · ↳ "ทำไหมแปลแล้วมีข้อความซ้อน เราจะแก้ยังไง"
- 7 ก.ย. 02:00 · `bccfc281` · "รีวิวระบบหของผมหน่อย" · — · ↳ "เขียนแผนงานมา"
<!-- session-index:auto:end -->

บันทึกประวัติการทำงานของ ZCode ทุก session เรียงจาก **ใหม่ไปเก่า** (ไฟล์นี้แยกจาก `docs/AI-WORKING-NOTES.md` ซึ่งห้ามแตะตามกฎเดิม — ไฟล์นี้คือฉบับของ ZCode)

กติกา: จบ session ไหนให้เพิ่ม entry ใหม่ **ด้านบนสุด** ของรายการ โดยระบุสิ่งที่ทำ หลักฐาน/ผลตรวจ สถานะ commit และลิงก์เอกสารละเอียดถ้ามี

---

## แก้ 3 ข้อจากรีวิว: export race, renderPolicyVersion และ error.tsx (poteto-mode Bug fix) 2026-12-06

### Status: **แก้ใน working tree บน `main` แล้ว ยังไม่ commit** (ผู้ใช้ยังไม่สั่ง commit) gate เต็มผ่าน ผลรีวิวโค้ดอยู่ในหัวข้อนี้

- **A. Export render race.** `renderExportPageImage` ใน `lib/export/pageRenderer.ts` รันผ่าน `#offscreen-image` ตัวเดียว ขณะที่ pool ของ ZIP/CBZ เปิด 3 worker. แก้ด้วยคิว FIFO ระดับโมดูล `withExclusiveOffscreenRender` (งานที่ reject ไม่บล็อกตัวถัดไป), `startRenderOrFail` สำหรับ throw แบบ sync และ `overlayRun.catch` ให้ rejection ของ overlay (ตัวจริงเป็น `async` ที่ `lib/translationOverlay.ts:133`) ล้มทันทีด้วยสาเหตุจริง แทนการรอ watchdog 10 ถึง 30 วินาที. เทสต์ใหม่ `tests/export/pageRenderer.test.ts` 3 ตัว เห็น RED ก่อนทุกตัว. เคส concurrent ล้มด้วย `expected [ 'pending', 'pending', 'resolved' ] to deeply equal [ 'resolved', 'resolved', 'resolved' ]`. เคส overlay reject ล้มด้วย `expected [ 'pending', 'pending' ] to deeply equal [ 'rejected', 'resolved' ]` ซึ่งบอกว่าคิวอย่างเดียวทำให้หน้าถัดไปโดนหน่วงไปด้วย. harness เดิมกลับจาก `["pending","pending","settled"]` เป็น `["settled","settled","settled"]`. post-mortem อยู่ที่ `docs/postmortems/2026-12-06-export-render-race.md`
- **B. renderPolicyVersion.** `lib/storage/projectStoreAppend.ts` เขียน session record โดยไม่มี field นี้ ทำให้ตอนโหลดภาพเรนเดอร์ของหน้าที่ใช้ auto source fill ถูกลบ. แก้บรรทัดเดียว `renderPolicyVersion: rawSession?.renderPolicyVersion ?? TEXT_RENDER_POLICY_VERSION`. ผมคงสูตร `??` หลัง agent ตั้งคำถาม เหตุผลคือ main save ประทับ field นี้ทุกครั้ง (`lib/projectStore.ts:258`) และ append เป็น writer ตัวเดียวที่ไม่ประทับ record ที่ไม่มี field จึงมาจาก append เอง. เทสต์ใน `tests/extension/workspaceAppend.test.ts` เพิ่ม 3 เคส (7/7). เคสที่ผมเพิ่มยืนยันว่าภาพที่ extension ส่งมาผ่านการโหลดครั้งถัดไปได้ และล้มถ้าไม่มีตัวแก้
- **C. error.tsx.** ไฟล์ใหม่ `src/app/error.tsx` เป็น route error boundary ตัวแรกของแอป. Next 16.3.6 ส่ง `{ error, retry }` ให้ error component (เอกสารใน `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/error.md` และ type จริง `error: unknown` ที่ `error-boundary.d.ts`) ผมจึงใช้ `retry` ไม่ใช่ `reset` ตามที่วางแผนไว้ก่อน. fallback แสดงหัวข้อภาษาไทย ปุ่ม "ลองใหม่" กับ "โหลดหน้าใหม่" รายละเอียดทางเทคนิคที่ผ่าน `redactLogText` และบันทึก crash ลง system log เพราะ logger ปัจจุบันฟังแค่ window `error`/`unhandledrejection` ซึ่ง boundary ไม่ยิง. เทสต์ `tests/workflow/errorPage.test.tsx` 6 ตัว รวม 2 ตัวที่ยิงผ่าน `ErrorBoundaryHandler` ตัวจริงของ Next
- **Gate:** `tsc --noEmit` 0, `npm run lint` 0, vitest เต็ม 1 รอบ **2611 ผ่าน 0 ล้ม 5 skipped** (319 ไฟล์) 214.21s. ตัวเลขเพิ่มจาก baseline 2600 เป็น 2611 ตรงกับเทสต์ใหม่ 11 ตัว. e2e `npm run test:e2e` **8/8** บน Chromium จริง 2 viewport รวมเคส boot โดยไม่มี uncaught page error
- **ยืนยันบน surface จริง:** เฉพาะ C. `next dev` พอร์ต 3999 + Playwright/Chromium ฉีดให้ `document.createElement("input")` โยน error แล้วกด "ตั้งค่า" ซึ่งบังคับ render ฝั่ง client. ผลคือ fallback แสดง มีปุ่มครบ รายละเอียดแสดงข้อความที่ฉีด บันทึกลง `superk_system_logs` มุมโค้ง 8px และกด "ลองใหม่" แล้ว workspace กลับมาเปิดตั้งค่าได้ (28 inputs, ไม่มี error ใหม่). **A ยังไม่ได้รัน export จริงในเบราว์เซอร์** เพราะ jsdom จำลองการโหลดภาพและ overlay เป็น mock. B ไม่ได้รันในเบราว์เซอร์เช่นกัน
- **รีวิวโค้ด:** ดูหัวข้อถัดไปด้านบนเมื่อเติมผล
- **บทเรียน:** (1) hydration ไม่เรียก `createElement` จึงต้องบังคับ client render โดยเปิด modal ถึงจะฉีด crash ระหว่าง render ได้ ส่วน error จาก effect ที่รันแบบ async เช่น `ResizeObserver.observe` ไม่ถูก boundary จับ (2) jsdom กำหนด `location.reload` เป็น unforgeable ต้องใช้ `vi.stubGlobal("location", ...)` (3) Blob ที่ผ่าน fake-indexeddb ไม่ใช่ Blob ของ window ใน jsdom ค่าที่โหลดกลับจึงเป็น `"[object Object]"` เทสต์จึง assert ว่ามี entry (4) แก้ไฟล์ด้วย `node -e` ต้องเขียน backslash สองชั้นใน JSON มิฉะนั้น `\n` กลายเป็นบรรทัดใหม่จริงและทำไฟล์เสีย (5) เทสต์กันค่าที่ไม่ใช่ Error เขียนพร้อมตัวกัน ต้องสลับไปโค้ด naive เพื่อพิสูจน์ว่าเทสต์ล้ม
- **ค้าง:** commit แบบ TDD cadence (เทสต์ล้มก่อน fix) เมื่อผู้ใช้สั่ง. รัน export ZIP/CBZ จริงอย่างน้อย 3 หน้าที่ยังไม่มี render ในแคช. watchdog ช่วงโหลดภาพ เพราะงานที่ `<img>` ไม่ยิง load/error จะบล็อกคิวทั้งหมด. `applyTranslationOverlay` อาจจบโดยไม่เรียก callback (`lib/translationOverlay.ts:174,191,205-206,212,231`). ข้อ 4 บังคับ PNG ไม่ทำตามคำสั่งผู้ใช้. เจอเพิ่มตอนรัน e2e: Next 16.3 แจ้งว่า `src/middleware.ts` เป็น convention ที่ deprecated แล้ว ให้ย้ายเป็น `proxy` (codemod `middleware-to-proxy`) ยังไม่ได้แตะ
- probe เบราว์เซอร์ของ C อยู่ที่ `scratch/zcode-c-browser/probe.mjs` (โฟลเดอร์นี้ถูก git ignore) รันด้วย `node scratch/zcode-c-browser/probe.mjs` โดยตั้ง `PROBE_BASE` เป็นพอร์ตของ dev server

## รีวิวทั้งระบบตามคำถาม "ระบบของผมมีอะไรที่ไม่ดี" (poteto-mode Investigation + scrutinize) 2026-12-06

### Status: **รอบรีวิวเป็น read-only ไม่มี commit.** 3 ข้อแรก (export race, renderPolicyVersion, error.tsx) แก้ตามคำสั่งผู้ใช้แล้วใน entry ถัดไปด้านบน ที่เหลือยังเป็นรายการค้าง

- **วิธีตรวจ:** explorer 4 มุม (state, server, pipeline, tests+CI) แล้ว lead อ่านโค้ดยืนยันข้ออ้างสำคัญเอง + รัน gate จริงบน working tree `bdfac6c` (package.json ที่ยังไม่ commit ตัด `install-hooks` ออกจาก postinstall)
- **Gate จริง:** `tsc --noEmit` 0, `npm run lint` 0, vitest เต็ม 3 รอบ: 212.45s (2597 ผ่าน 3 timeout), 193.19s (2600 ผ่าน 0 ล้ม), 179.31s (2600 ผ่าน 0 ล้ม), 5 skipped ทุกรอบ. รันแยก 3 ไฟล์ที่เคย timeout ก็มี 1 timeout ตัวอื่นแทน. ต้นตอ: helper เปิด PowerShell ให้เวลา 60,000ms (`tests/scripts/productionWatchdog.test.ts:18,215`) แต่เทสต์ใช้ค่า default 5,000ms ของ vitest, watchdog sleep จริง (`scripts/production-watchdog.ps1:127`), และเทสต์ตัวแรกของไฟล์จ่ายต้นทุน cold start (3424ms เทียบ ~400ms)
- **Bug ที่ทำซ้ำได้ รุนแรงที่สุด:** `renderExportPageImage` ใช้ `#offscreen-image` ตัวเดียว (`lib/export/pageRenderer.ts:87-148`) ขณะที่ pool ของ CBZ/ZIP รัน 3 worker (`lib/export/exportStrategies.ts:408,450-452`). worker ที่แพ้ไม่ settle และไม่มี timeout เพราะตัวจับเวลาตั้งเฉพาะใน `startRender`. harness เรียกฟังก์ชันจริง: sequential 3/3 settle, concurrent `["pending","pending","settled"]`. เริ่มที่ `bfa11e6` (2026-11-19) ที่เปลี่ยน loop เดี่ยวเป็น pool, แคชเรนเดอร์มีแค่ 8 หน้า (`hooks/useTranslationSessionPersistence.ts:19`), default export คือ "translated". **ยังไม่ได้รันในเบราว์เซอร์จริง.** ไฟล์ harness อยู่ที่ `C:\Users\PC\AppData\Local\Temp\superk-probe\tests\exportRenderRace.test.ts` (ต้องวางใน `scratch/` ที่ถูก ignore แล้วรัน `npx vitest run --root . --dir scratch/<dir>`)
- **ยืนยันแล้วจากโค้ด:** handoff ของ extension เขียน session โดยไม่มี `renderPolicyVersion` (`lib/storage/projectStoreAppend.ts:115-124`) ทำให้ตอนโหลดลบภาพเรนเดอร์ของหน้าที่ใช้ auto source fill (`lib/projectStore.ts:450-460`); `getResource`, `rehydrateSourceUrl`, `restoreRenderedImage`, `handleMemoryPressure` ไม่มีผู้เรียก และงบหน่วยความจำลงทะเบียนด้วยเดาคงที่ 1MB/256KB (`hooks/useCleaningOrchestrator.ts:145,148`); ไม่มี error boundary และไม่มี CSP; cloud mode ที่ไม่ตั้งรหัสผ่าน = เปิด (`src/middleware.ts:12-15`); `lib/server/rateLimiter.ts` ไม่ได้ต่อใช้; export บังคับ JPEG 0.9 (`lib/overlay/exportTranslatedImage.ts:99`); OCR โหลดโมเดลใต้ `_jobs_lock` (`ocr-service/app/jobs.py:445-449`); paddle ไม่อยู่ใน requirements และ fallback เงียบ; CI ไม่มี `next build`, e2e รัน `npm run dev`; madge guard ใน CI มองไม่เห็น alias เพราะไม่ส่ง `--ts-config` ขณะที่พบ 20 วงจร (ทุกวงจรถูกตัดด้วย type-only edge); git hook ไม่ได้ติดตั้งบนเครื่อง; โมดูลตายหรือ test-only 11 ไฟล์ 1,035 บรรทัด
- **ความเสี่ยงเพราะ repo เป็น PUBLIC** (`gh repo view` ยืนยัน): ภาพตัวอย่างจริงกว่า 3MB ใน `public/` (`ocr-service/tests/test_screentone.py:12` ยังใช้ `public/comparison` อยู่ อย่า grep แค่ `comparison/` เพราะโค้ดประกอบ path ทีละ segment), `.agents/` 142 ไฟล์รวม exe 14.4MB ถูก track ทั้งที่ `.gitignore` มี `.agents/`, ไม่มี LICENSE, path เฉพาะเครื่อง 7 ไฟล์. สแกนรูปแบบ key (AIza, sk-, ghp_, github_pat_) ไม่พบในไฟล์ที่ track และในประวัติ 712 commits
- **ตัวเลขอื่น:** `npm audit` prod 12 ช่องโหว่ (1 critical, 5 high); Node 22 ใน CI / 26.12.1 บนเครื่อง / `@types/node` ^20; CI กับ Docker ติดตั้ง Python จาก `requirements.in` ที่ไม่ pin ทั้งที่มี lockfile; production มี catch 396 จุด (~168 กลืน error โดยไม่ log ตาม heuristic ของ regex); `extractTextColors` เป็นฟังก์ชันเดียวยาวบรรทัด 43-914; ปิด `exhaustive-deps` 51 จุด (explorer ไล่ 6 ไฟล์หลักแล้วไม่พบ path ที่ให้ค่าผิด)
- **ข้อที่ยังเป็นอนุมาน รอ repro ในเบราว์เซอร์:** optimistic render เพิ่ม revision ที่ sizing เฝ้าดูอยู่ (`hooks/useTranslationCropAndRender.ts:96-101,347`) จึงอาจยกเลิกคำแปลของตัวเอง, export วาดข้อความแปลทับภาพต้นฉบับเมื่อ cleaning result ยัง restore ไม่เสร็จ (`hooks/useExportOrchestrator.ts:528,652-654`), budget revoke object URL ที่ `pages[].url` ยังใช้ (`lib/lifecycle/workspaceResourceManager.ts:196-205`)
- **บทเรียน:** เปิด subagent พร้อมกัน 4 ตัวจะล้ม 2 ตัวด้วย "Too many requests in progress" (เปิดได้ครั้งละ 2), vitest โหลดไฟล์ทดสอบจากนอก root ไม่ได้, ต้องยืนยันข้ออ้างของ explorer ทุกข้อก่อนรายงาน (เจอข้อผิด 3 ข้อ: วงจร "type-only ทั้งหมด", README อ้าง MIT, `public/comparison` ไม่มีใครใช้)

## Wave 1 HeaderHost split จบครบ 2 เฟส — จับบั๊กสคริปต์ย้าย 2 จุด (poteto-mode, god-file split) — 2026-11-29

### Status: **push แล้ว** Phase 1 `fcbc97d` (MobileMenuDrawer) + Phase 2 `5268403` (5 subcomponents) — WorkspaceHeaderHost.tsx 1,063 → **388** บรรทัด เป้า < 500 ของแผนผ่าน

- **ของที่ย้าย (verbatim พิสูจน์ byte-per-line):** เฟส 1 = mobile menu drawer 392 บรรทัด → `components/workspace/header/MobileMenuDrawer.tsx` (511 บรรทัด รวม formatStopwatchTime ที่ย้ายมาพร้อม re-export คง path เดิมที่ useTranslationWorkspaceCoordinator + เทสต์ import); เฟส 2 = HeaderSaveStatus (44), DesktopEmptyStateControls (16), DesktopUtilitiesGroup (161), DesktopPrimaryActions (85), MobileHeaderControls (71) ใน `header/` ทั้งหมด รับ props ชุดเดิมผ่าน `Pick<WorkspaceHeaderHostProps, ...>` ชื่อ prop ไม่เปลี่ยนตามกฎแผน ส่วน handleUndo/handleRedo คงอยู่ใน host แล้วส่งผ่าน (เลี่ยง duplicate undoManager+toast logic)
- **บั๊กที่จับได้ระหว่างงาน (พิสูจน์ว่าเกตทำงานจริง):** (1) ตัด anchor ผิดครั้งแรกที่ `</>,` มี comma ต่อท้าย (fragment ของ createPortal) จับด้วย assertEq ของสคริปต์ก่อนเขียนไฟล์ (2) slice ของเฟส 2 ตก `) : (` หนึ่งบรรทัด (off-by-one anchor 314) tsc จับ (3) **slice โลโก้ 231-245 หลุดจาก host ทั้งก้อน** tsc ผ่านเพราะ JSX ไม่อ้างอิงตัวแปร แต่เทสต์ empty-state (SuperK Logo) ล้มแบบ deterministic เฉพาะรวม 3 ไฟล์ ตอนแรกหน้าตาเหมือน noise ตระกูลเดิม รีบไล่ DOM dump เจอ `<div .../>` ว่างเปล่า จึงแก้ — บทเรียน เทสต์ล้มซ้ำจุดเดียวถือว่า deterministic จนพิสูจน์ได้ว่าเป็น noise และ structural check ต้องครอบ "ส่วนที่คงอยู่" ไม่ใช่เฉพาะก้อนที่ย้าย (เพิ่ม sweep ทุก className/aria-label/handler line ข้ามชุดไฟล์ 42+15+handler ครบ)
- **พิสูจน์:** tsc 0 / lint 0 / WorkspaceHeaderHost 12 + Docking 2 + useWorkspaceController 4 = 18/18 / เต็มชุด **2501 ผ่าน 0 ล้ม 4 skipped** (skip ทั้งหมดเป็นเงื่อนไขสภาพแวดล้อม cbzCorpus ต้อง SUPERK_BENCH_FOLDER + live service :8765/:3000 ยืนยันจาก skipIf/ctx.skip ในโค้ด ไม่เกี่ยว split) / e2e **8/8** บนเบราว์เซอร์จริงรวมเกต z-layer (Settings modal เหนือ header) ที่แผนห้ามถอย / ตัวเลข 2503→2501 = 2 เทสต์ live-service เปลี่ยนเป็น skip เพราะเซอร์วิสไม่ได้รัน
- **ค้าง Wave 1:** MaskEditor เฟส 2-3 (useMaskEditorCanvas + side panel), SettingsModal เฟส 2-3 (แยก section + useSettingsForm) — HeaderHost เสร็จสมบูรณ์ รอผู้ใช้เปิดหน้าจริงดู screenshot รอบเดียวตามแผน (เกต e2e แทนตาได้แล้วแต่ผู้ใช้ควรเห็นเองรอบหนึ่ง)

## Wave 1 เริ่มแล้ว — MaskEditor Phase 1 + SettingsModal Phase 1 ลงแล้ว (poteto-mode, god-file split) — 2026-11-29

### Status: **push แล้ว** MaskEditor P1 `6e4358d` + SettingsModal P1 `b04e71e` (CI `46172332622` success และ CI ของ `6e4358d` เขียว) — ตามกฎเหล็กข้อ 2 ทีละไฟล์ทีละเฟส

- **MaskEditor Phase 1 (`6e4358d`):** pure canvas/brush helpers 12 ฟังก์ชัน (maskHasPixels, maskOverflow, normalizeDisplayMask, loadMaskImage, cloneImageData, canvasToBlob, interpolateBrushPoints, applyEditorBrushInPlace, applyEditorBrush, isExcludedPixel, hasExcludedPixels, hasRestorePixels, isRecoveredResult, encodeAuthorizedMask) ย้ายไป `lib/cleaning/maskCanvas.ts` (272 บรรทัด ทั้งหมด export) — MaskEditor 2,442 → **2,179** ตรวจชื่อโมดูลซ้ำก่อนสร้างตามแผน (maskUtils/maskEdits มีอยู่ ไม่ชน); เทสต์ MaskEditor 46/46
- **SettingsModal Phase 1 (`b04e71e`):** splitApiKeySlots/joinApiKeySlots → lib/translation/modelPreference.ts (export), interface GeminiCatalogModelView + isUnstableImageModel + catalogModelMeta → lib/translation/imageModelChoices.ts — SettingsModal 2,926 → **2,868**
- **บทเรียน:** ย้าย declaration ด้วย node script ต้อง normalize CRLF ก่อน (match บรรทัดล้มเหลวเงียบ ๆ เมื่อไฟล์ CRLF); splice แบบบรรทัดเสี่ยงมองข้าม export line ของ component — พิสูจน์ด้วย tsc ทุกรอบและคืนไฟล์จาก HEAD เมื่อเนื้อหาเสียหาย
- **พิสูจน์:** tsc 0 / lint 0 / เทสต์ MaskEditor 46 + Settings suites เขียว / เต็มชุด **2503 ผ่าน 0 ล้ม** (productionWatchdog noise 1 เคส เดี่ยวผ่าน 9/9)
- **ค้างของ Wave 1:** HeaderHost split (JSX ยังไม่แตะ), MaskEditor เฟส 2-3 (useMaskEditorCanvas + side panel), SettingsModal เฟส 2-3 (แยก section ตาม state + useSettingsForm) — รอ gate ผู้ใช้

## Wave 0 Phase 3 — batch orchestration ย้ายไป batchOrchestrator.ts พร้อมเกต cancel ผ่าน (poteto-mode, god-file split) — 2026-11-29

### Status: **push แล้ว** commit `210b4d0` (CI รอยืนยันตอนจด) — useTranslation.ts 3,833 → **3,175** (สามเฟสรวม 4,604 → 3,175 = −1,429) `lib/translation/batchOrchestrator.ts` 858 บรรทัดใหม่

- **ของที่ย้าย (คำต่อคำ):** handleTranslateAll (~555 บรรทัด วงจรแปลทั้งเล่ม), prepareSafely, executeConcurrentRetry, retryFailedPages, retryFailureGroup, cancelTranslateAll — เป็น `useBatchTranslationOrchestrator(deps 43 ชื่อ)` โดย **state/ref ทั้งหมดคงอยู่ใน hook** (isTranslatingAll, translateAllProgress, translationStopwatchRef, batchFailures, quotaCooldownByGroup, translationAbortRef ฯลฯ) และส่งผ่าน deps เพราะ isTranslatingAll ถูกอ้างใน deps array ตั้งแต่บรรทัด ~714 — ย้าย state ลง factory จะเกิด TDZ ตอน render
- **เกตเหล็กของแผนผ่าน:** เทสต์ cancel `useTranslation.atomicCancel` + `useTranslation.batchConcurrency` **3/3 ผ่าน** ก่อนรวม ตามข้อ 5 ของแผน
- **deps array 3 จุดเพิ่มชื่อที่ eslint ร้องขอ** (retryFailedPages/retryFailureGroup/executeConcurrentRetry) ทั้งหมดเป็น ref/setter เสถียรหรือค่า prop — พฤติกรรมไม่เปลี่ยน และผมไม่ใช้ eslint-disable สำหรับกลุ่มนี้ (ใช้เฉพาะเมื่อ deps array ถูกจูนด้วยเหตุผลจริง)
- **จุดเรียนรู้:** deps array ของ effect ที่ 707 โดน script trim ลบ markPageDirty/activeBubbles ไปด้วย (match 4-space ทั้งไฟล์) — ตรวจด้วยการนับ entry 4-space เทียบ HEAD แล้วคืนครบ; สคริปต์ normalize call block สองบล็อกต้องกำหนดชุดชื่อรายบล็อก ไม่หว่างทั่วไป
- **พิสูจน์:** เกต cancel 3/3 / tsc 0 / lint 0 findings / เต็มชุด **2503 ผ่าน 0 ล้ม** / e2e 8/8
- **ต่อไป:** Wave 0 สิ้นสุด (เฟส 4 performTranslation ladder ต้องมี live baseline หน้า blocked ก่อน, เฟส 5 session persistence ท้ายสุด ตามเงื่อนไข gate เดิม) — ถัดไปคือ Wave 1 (WorkspaceHeaderHost → SettingsModal → MaskEditor) รอ gate ผู้ใช้

## Wave 0 Phase 2 — กลุ่มตรวจ/ซ่อมย้ายไป reviewRepair.ts (poteto-mode, god-file split) — 2026-11-28

### Status: **push แล้ว** commit `54318af` (CI รอยืนยันตอนจด) — useTranslation.ts 4,310 → **3,833** (รวมสองเฟส 4,604 → 3,833 = −771) `lib/translation/reviewRepair.ts` 585 บรรทัดใหม่

- **ของที่ย้าย (7 actions คำต่อคำ):** inspectReviewIssues, confirmPointReview, applyRepairEntries (+interface RepairEntry), repairWholeBook (พร้อมสัญญา eslint glossary-deps ย้ายตาม), cancelWholeBookRepair, applyAllSuggestedReviews, confirmAllPageReviews, replaceBubbleText — เป็น custom hook `useReviewRepairActions(deps)` (ตั้งชื่อขึ้น use เพื่อกฎ react-hooks) state isRepairingBook ย้ายเข้า factory, bookRepairAbortRef คงอยู่ใน hook (unmount effect ใช้) แล้วส่งเป็นพารามิเตอร์
- **deps 28 ชื่อ:** refs/values ทั้งหมดจาก hook รวม pagesRef, renderAndCacheTranslation, getPageTargetLanguage, setCacheRevision, translationOperationLockRef, getCleanedPageUrlRef, glossary, isTranslating/isTranslatingAll — destructure ให้ชื่อตรงเดิมเพื่อคง deps array เดิมทุกบรรทัด; deps array 7 จุดมี eslint-disable พร้อมเหตุผล (refs จาก deps object ไม่โดนแยก stable เหมือน useRef ตรง scope)
- **จุดเรียนรู้กระบวนการ:** สแกน identifier สองรอบยังตก (renderAndCacheTranslation ฯลฯ) ใช้ tsc เป็นตัวระบุชื่อที่ขาดครบกว่า; return-type ที่เขียนเองผิด (replaceBubbleText จริงเป็น options-object) จึงให้ TS infer ล้วน; node อ่าน /tmp ต้องใช้ path Windows เต็ม; ไฟล์ CRLF ทำ string-equality ไม่ match ต้อง normalize ก่อนแทนที่
- **พิสูจน์:** tsc 0 / lint 0 findings / ชุดครอบคลุม 148 ไฟล์ 1396 เคสเขียว / เต็มชุด **2503 ผ่าน 0 ล้ม** / e2e 8/8
- **ต่อไป:** Wave 0 เฟส 3 (batch orchestration ~780 บรรทัด) ระวัง cancel ต้องหยุดจริง เทสต์ cancel ต้องผ่านก่อนรวม รอ gate ผู้ใช้

## Wave 0 แผนแยก God Files — เฟส 1 ของ useTranslation ลงแล้ว (poteto-mode, merge playbook) — 2026-11-28

### Status: **push แล้ว** commit `9432184` (CI รอยืนยันตอนจด) — useTranslation.ts 4,604 → **4,310** ตามแผน Downloads/plan.md (แผนแยก God Files ทั้งระบบ รีวิวแล้วตรงทุกตัว 19/19 ไฟล์)

- **ของที่ย้าย:** helper กลุ่ม runtime ออกจาก useTranslation → `lib/translation/runtimeHelpers.ts` (formatElapsedClock, waitForRetry, deduplicateBubbleSFX, sendDesktopNotification, waitForImageReady, enrichBubblesWithColorProfiles) + `lib/translation/types.ts` (type กลุ่ม batch/summary/review) + เทสต์ migration `tests/state/useTranslationStoreMigration.test.ts`; sfxMode/สอง setting อื่น migrated ใช้ useWorkspaceSetting ผ่าน store
- **conflict-aware merge:** patch ฝัง event bus/store ฉบับตัวเองซึ่งชนกับที่รวมไปแล้วใน 8aff084 — ตัดสินเก็บฉบับที่ commit แล้ว (10-key store + legacy migration) และยอมรับ 3 semantics จาก patch: emit รับ payload `X | undefined` ได้ (undefined extends P), boolean serialize ราย key (autoFitContour = /, ตัวอื่น = 	rue/alse ทั้ง canonical+legacy), และ **set แบบชัดเจนต้อง persist เสมอแม้ค่าซ้ำ** (dedupe เฉพาะ notification)
- **จับ regression จริงจาก patch:** sfxLiveToggle ล้มเพราะ store ยุค e2e ของผม dedupe การเขียนตั้งแต่ต้น → set ซ้ำค่าเดิมไม่ persist ผิดสัญญาแอป — แก้ด้วยย้าย early-return ไปหลัง write block (ยืนยันเทสต์เดิม idempotent-notification ยังผ่าน)
- **เทสต์ใหม่ 2 ไฟล์ต้อง polyfill localStorage ตาม idiom useCleaning (jsdom ของ repo ไม่มี localStorage จริง)**
- **พิสูจน์:** tsc 0 / lint 0 findings / tests/state 8 เคส + sfxLiveToggle 2 เคส / เต็มชุด **2503 ผ่าน 0 ล้ม** (5 เฟล์รอบแรก = 3 noise เดิม + 1 regression ที่แก้ + 1 noise) / e2e 8/8 / madge เขียว
- **ต่อไปตามแผน:** Wave 0 เฟส 2 (กลุ่มตรวจ/ซ่อม ~580 บรรทัด → lib/translation/reviewRepair.ts) เสี่ยงต่ำสุดที่เหลือ — รอ gate ผู้ใช้

## รวม patch e2e + state store จาก Muse พร้อมแก้บั๊ก 2 จุด (poteto-mode, merge playbook) — 2026-11-28

### Status: **push แล้ว** commit `8aff084` (CI รอยืนยันตอนจด) — patch 7 ไฟล์ตั้งบน 8d0ecfb ตรง HEAD-context จับบั๊กจริงได้ 2 จุด (ต่างจากรอบก่อนที่ patch ผ่านมาสะอาด)

- **ของที่ landed:** (1) Playwright e2e `e2e/workspace.spec.mjs` 4 เทสต์ invariant จริงบนเบราว์เซอร์ ×2 viewport (boot ไร้ pageerror, Settings modal hit-test ผ่าน z-layer, toolbar ไม่ทับ dialog, focus-mode ไม่ทับ export) เรียกด้วย `npm run test:e2e` ไม่อยู่ใน CI (2) `lib/state/workspaceEventBus.ts` typed event bus `superk:*` (ยังไม่มีผู้เรียก = ศูนย์ผลกระทบ runtime) (3) `lib/state/workspaceSettingsStore.ts` settings store ผ่าน useSyncExternalStore canonical keys + legacy migration (gemini_allow_preview_models, manga_clean_toolbar_*, remnantPanelSide) + storage event sync (4) eslint ignore e2e/** + script test:e2e
- **บั๊ก 1 TS2345:** `readRawFromStorage(spec: KeySpec<keyof Snapshot>)` — KeySpec<K> method-invariant ส่ง KeySpec<sfxPolicy> ไม่ได้ แก้เป็น structural `{ canonicalKey; legacyKeys? }` พร้อมคอมเมนต์เหตุผล variance
- **บั๊ก 2 jsdom ไม่มี localStorage (probe ยืนยัน window.localStorage undefined):** เทสต์ของ patch ล้ม 3/4 — แก้ด้วย polyfill idiom เดียวกับ useCleaning.test.tsx ในไฟล์เทสต์ → 4/4 ผ่าน
- **เพิ่มนอก patch:** `npm i -D @playwright/test@1.65.1` + chromium (patch เพิ่มแค่ script ค้างเดิมจะรันไม่ได้)
- **พิสูจน์:** e2e **8 passed** (4×2 viewport) กับ dev server :3000 จริง / tsc 0 / lint 0 findings / เต็มชุด **2499 ผ่าน 0 ล้ม**
- **หมายเหตุ:** store/eventBus เป็น foundation ยังไม่มี component ใช้จริง — งาน migrate component เดิมไปใช้เป็นจุดต่อยอดถัดไปของฝั่ง Muse

## รวม patch 2 ตัวจาก Muse: lint warning contracts + fit golden-master (poteto-mode, merge playbook) — 2026-11-28

### Status: **push แล้ว** commit `1d22037` (lint contracts) + `2494e54` (characterization) ตั้งบน 8d0ecfb แม้ patch ประกาศ base eaca1f3 (HEAD เดินหน้า 1 commit) CI รอยืนยันตอนจด

- **lint-warning-contracts (1d22037):** comments-only 4 จุด เขียน eslint-disable-next-line พร้อมเหตุผลที่ warning ที่เหลือคือพฤติกรรมที่จูนไว้จริง (useVirtualizer ไม่ memo ได้ / performTranslation ตั้งใจไม่ useCallback / glossary คือ refresh trigger / bubbleCacheRef เป็น ref เสถียร) → npm run lint 0 findings by declaration แก้พฤติกรรมต่อไปต้องลบ suppression ที่มีเหตุผลเขียนไว้ชัด
- **fit-characterization (2494e54):** golden-master 28 เคส pin ผล fitBubbleTextWithinBounds ตรงทั้ง object (fixture 617 บรรทัดจาก eaca1f3 deterministic sha256 ซ้ำตรง) + GENERATE_FIT_FIXTURES=1 gate + meta-test กันเคสไม่มี fixture — ปิดจุดอ่อนเดิมที่เทสต์แบบ property ผ่านได้แม้ geometry ขยับ
- **จัดการ base เหลื่อม:** patch base eaca1f3 แต่ HEAD 8d0ecfb ยืนยัน lib/bubbleLayoutOptimizer ไม่โดนระหว่างนั้น → golden ยังตรง (พิสูจน์ 54 passed + 1 skipped generator ตรงรายงานผู้แต่งเป๊ะ); PageViewer/useTranslation ใช้ context matching ได้ offset อัตโนมัติ; ตัด hunk docs/AI-WORKING-NOTES.md ตามกฎห้ามแตะไฟล์นั้น
- **พิสูจน์:** tsc 0 / npm run lint 0 findings / characterization 29+optimizer 25 / ครอบคลุม 5 กลุ่ม noise 1 เคสรอบแรกหายเมื่อรันซ้ำ / เต็มชุด **2495 ผ่าน 0 ล้ม**
- **ค้าง:** entry ของ Muse ใน AI-WORKING-NOTES.md ไม่ได้รวมตามกฎ (ผู้เขียนโน้ตรวมเองได้เมื่อไรก็ได้) / ผู้ใช้ทดสอบจริงหน้าโทน + หน้า organize เพี้ยนยังรอ

## รวม 5-phase upgrades จาก superk-c7bde73-pstack-5phase-upgrades-v2.zip (poteto-mode, merge playbook) — 2026-11-28

### Status: **push แล้ว** commit `5e00160` (CI รอยืนยันตอนจด) — patch 13 ไฟล์จาก AI ภายนอก ตั้งบน c7bde73 ตรง HEAD พอดี รีวิวเจาะจุดก่อนรวมและจับบั๊กได้ 1 จุด

- **เนื้อหา 5 เฟส:** (1) provider OpenAI-compatible: ModelPreference เพิ่ม apiKey + presets 6 ค่าย (Ollama/LM Studio/OpenRouter/Groq/Mistral/NVIDIA NIM) + ช่อง API key ใน SettingsModal + probeLocalEngine ส่ง Authorization Bearer (2) stopwatch extraction: computeStopwatchSnapshot แยกเป็น lib/translation/stopwatch.ts (3) async canvas encode: canvasToBase64Async ใช้ toBlob + jsdom guard + timeout race แทน toDataURL sync 4 จุดใน useTranslation (4) benchmark_detector.py ใหม่ใน ocr-service (โหมด --dir จริง + --smoke) (5) CI เพิ่ม node --check chrome-extension/*.js
- **รีวิวเทียบโค้ดจริง:** ยืนยัน chrome-extension มี 6 js / ซิกเนเจอร์ detector 6/7 ตรง (_merge_adjacent_blocks, from_model_store, LetterboxTransform, refine_mask, PixelRect, RefinedMask.mask) / เจอบั๊กจริง `ModelStore(settings.model_dir)` ขาด arg manifest = TypeError ตอนรัน --dir — แก้เป็น `ModelStore(settings.model_dir, {})` พร้อมคอมเมนต์เหตุผล (TextDetector อ่าน ctd-fp16.onnx ตรงจาก model_dir จึง manifest ว่างปลอดภัย)
- **จัดการชนกับงานยังไม่ commit:** useTranslation.ts มีงาน dedup ของ session 26-27 พ.ย. ปนอยู่ — สเตจเฉพาะ hunk ของ patch ด้วย sub-patch + hash-object และยืนยัน blob hash = dd802a7 ตรงกับที่ผู้แต่ง patch ประกาศ (byte-identical) งานเก่ายังคงอยู่ใน working tree ไม่หาย
- **เหตุดิสก์ชั่วคราว:** ระหว่าง staging ไดรฟ์ F: สร้างไฟล์ใหม่ไม่ได้ทั้งไดรฟ์ (No such device, แก้ไขไฟล์เดิมยังได้) ค้าง ~10 นาทีแล้วหายเอง ไม่กระทบข้อมูล รายงานไว้ให้ผู้ใช้เฝ้าสังเกต
- **pre-push guard จับเพิ่ม:** ruff E501 บรรทัด print ยาว 144 ใน benchmark — ตัดสตริงแล้ว amend ก่อน push สำเร็จ
- **พิสูจน์:** tsc 0 / eslint warnings เดิม 2 (baseline ยืนยันด้วย lint ไฟล์ HEAD) / ruff clean / py_compile ผ่าน / node --check 6 ไฟล์ผ่าน / เทสต์ใหม่ 30 เคส / ครอบคลุม 181 ไฟล์ 1681 เคส / เต็มชุด **2464 ผ่าน 0 ล้ม** / madge gate เขียว
- **หมายเหตุ:** ชื่อโมเดลใน presets (เช่น gemma-4, nemotron-3.5-super-vl) เป็น default สมมติจากผู้แต่ง patch แก้ได้ใน UI ไม่กระทบ logic

## แก้จัดระเบียบไม่ตรงบับเบิ้ลต้นฉบับ — balloon snap จากพิกเซลภาพ (poteto-mode, systematic debugging) — 2026-11-28

### Status: **push แล้ว** commit `4a6d817` (CI รอยืนยันตอนจด) — ต้นเหตุคือ organize ยึดกล่องจากโมเดล (b.box) ล้วน ซึ่งกระชับ/เลื่อนไม่ตรงลูกโป่งจริง ทำให้ทุกโหมด (รวม ตามตำแหน่งต้นฉบับ) วางข้อความคลาดลูกโป่ง ผู้ใช้เลือกแนวทาง "สแนปเข้าลูกโป่งจริงจากภาพ"

- **หลักฐานการวินิจฉัย:** อ่านโค้ดยืนยันทั้ง fitBubbleTextWithinBounds (bx=geom.x ในโหมด original, bx=cx-w/2 ใน readable) และเรนเดอร์ (translationOverlay:484) ยึดพิกัดเดียวกันจาก b.box → ภาพที่เห็นเหลื่อม = กล่องตรวจจับเพี้ยนเอง; วัดภาพหน้าจอผู้ใช้เชิงตัวเลข (RapidOCR หากล่องข้อความ + blob detection หาลูกโป่งขาว) พบ offset ไม่ยูนิฟอร์ม (+7..+128px) ปฏิเสธสมมติฐาน shift ระบบทั้งภาพ
- **ทางแก้ lib/balloonSnap.ts (บริสุทธิ์ พิสูจน์ด้วย synthetic buffer):** ต่อกล่อง หา seed ขาว 9 จุด → flood fill เฉพาะบริเวณค้นหา (ขยาย 1.2x) หยุดที่ขอบลูกโป่ง → เกจ 4 ชั้น คือ seed ขาว <2 จุด = null, fill แตะขอบเขตค้นหา >5% = รั่ว null, โตเกิน 2.65x ต่อมิติ / 7x ต่อพื้นที่ = null, output = union(ภูมิภาค, กล่องเดิม) หดไม่ได้ — กล่อง null ใช้กล่องเดิม (graceful)
- **boxesFromBubbles:** ข้าม SFX (sfx/is_sfx/isSfx), isInvalidBox, deleted, กล่อง [0,0,1000,1000]
- **wire hooks/useBubbleOrganizeOrchestrator.ts:** refineBubblesWithBalloonSnap โหลดภาพ clean (cleanUrl fallback pageUrl) วาด canvas getImageData แล้วสแนปก่อน autoOrganizePageBubbles ทั้ง flow หน้าเดียวและทุกหน้า — jsdom ต้องมี setTimeout resolve(null) guard ไม่งั้นเทสต์ค้าง (เจอเองตอนเทสต์ hook ล้ม 4 เคส, baseline stash ยืนยันเป็นฝั่งผม)
- **พิสูจน์:** เทสต์ balloonSnap 8/8 / hook orchestrator 5/5 / workspace 235 เขียว / ครอบคลุม 180 ไฟล์ 1677 เคส / เต็มชุด **2461 ผ่าน 0 ล้ม** / tsc 0 / eslint 0 / madge gate overlay เขียว
- **เรื่อง parallel session:** พบงานยังไม่ commit 27 ไฟล์ใน tree จาก session 26-27 พ.ย. (dedup translation + UI collision fixes, โน้ต AI-WORKING-NOTES ยืนยัน VERIFIED WORKING พร้อมหลักฐาน, remote เดินเป็น 7faaa1a) — commit นี้สเตจเฉพาะ 3 ไฟล์ของงานนี้ งาน session เก่ายังทิ้งไว้ใน tree ให้ผู้ใช้ตัดสินใจ

## แผนแยก bubbleInteraction — Phase 6 ลบ shim จบ 7 เฟส (poteto-mode, refactoring playbook) — 2026-11-23

### Status: **push แล้ว** commit `4c7d7de` (CI `45055779020` success) — **แผนแยก bubbleInteraction จบครบ 7 เฟส** lib/overlay/bubbleInteraction.ts ถูกลบ orchestrator import ตรง lib/overlay/* ทุกชื่อ

- **พบจากการผ่าจอบก่อนแก้:** จุดเรียก wireBubbleResizeChrome (translationOverlay.ts:818) ทิ้งค่า return ไม่ assign จึงไม่ต้องมี composer ตัวกลางเลย — orchestrator สร้าง resizeChromeDeps object เดียวแล้ว spread เข้า wireBubbleResizeHandles (เติม cancelDragPreviews) + wireBubbleToolbar (เติม chromeHandles + chromeControlsByWrapper) ตาม principle-laziness-protocol ตัดทั้งชั้น composer
- **import ตรง 5 ชื่อ:** wireBubbleSelectionAndMove ← bubbleMove / wireBubbleResizeHandles ← bubbleResizeHandles / wireBubbleToolbar ← bubbleToolbar / createSelectionChrome ← selectionChrome / pruneOverlayCleanups ← overlayLifecycle — ผู้เรียก bubbleInteraction มีไฟล์เดียว (translationOverlay.ts) ยืนยันด้วย grep ทั้ง repo
- **โครงสร้างสุดท้าย lib/overlay 16 ไฟล์:** interactionTypes / overlayLifecycle / selectionChrome / bubbleStyleActions / bubbleMove (584) / bubbleResizeHandles (618) / bubbleToolbar (464) + utility เดิม (bubbleRenderer, bubbleEditor, bubbleTextFit, canvasFont, sourceGeometry, overlayTypes, overlayAdjustmentStore, qualityReviewActions, exportTranslatedImage) — translationOverlay.ts เหลือ 906 บรรทัดเป็น orchestrator เท่านั้น
- **พิสูจน์:** tsc 0 / eslint 0 / ชุดครอบคลุม 175 ไฟล์ 1611 เคสเขียว / madge gate overlay เขียว / CI success ทั้งสอง job
- **เต็มชุด noise รอบเดียว:** productionLauncher timeout (ตระกูลเดิมจาก Phase 2) รันเดี่ยวผ่าน 3/3 ต่างจากรอบก่อนที่ล้ม SettingsModal+productionWatchdog — ยืนยันเป็น contention ไม่เกี่ยว diff
- **ค้างสุดท้ายของทั้งแผน:** manual smoke checklist มือ (เลือก bubble, ลาก 3 ชนิด, คีย์บอร์ด, toolbar, สลับหน้า) รอผู้ใช้ทดสอบ — โค้ดทุก phase เขียวแล้ว

## แผนแยก bubbleInteraction — Phase 5 ย้าย selection/move ไป bubbleMove.ts (poteto-mode, refactoring playbook) — 2026-11-23

### Status: **push แล้ว** commit `2f4400b` (CI `45054461728` success) — bubbleInteraction เหลือ 68 บรรทัด = shim re-export + BubbleResizeChromeDeps + composer เท่านั้น เหลือ Phase 6 ลบ shim

- **bubbleMove.ts (584 บรรทัด):** interface BubbleSelectionMoveDeps (23 ฟิลด์) + wireBubbleSelectionAndMove ย้ายคำต่อคำ (hover/selection styling, drag preview loop, keyboard, live editor / delete / font-size actions) — body ใช้ import ครบ 10 ชื่อ ตรวจด้วย grep นับต่อชื่อก่อนเขียน header
- **shim:** bubbleInteraction re-export { wireBubbleSelectionAndMove, BubbleSelectionMoveDeps } จาก bubbleMove ผู้เรียกเดียว (translationOverlay.ts:39,785) ไม่ต้องแก้; ลบ import ตาย 10 ชื่อที่ตาม body ย้ายบ้าน
- **พิสูจน์:** tsc 0 / eslint 0 / ชุดครอบคลุม 175 ไฟล์ 1611 เคสเขียว / madge gate overlay เขียว / CI success
- **เต็มชุดบนเครื่องเจอ noise ตามแพตเทิร์นเดิม:** รอบแรกล้ม workspaceAccessibility SettingsModal (เดี่ยวผ่าน 8/8) รอบสองล้ม productionWatchdog+serviceOwnership timeout (เดี่ยวผ่าน 13/13) — ล้มต่างกันทุกรอบ ไม่เกี่ยว diff overlay สรุปเป็น contention และใช้ CI เป็นเกตจริง ตามบทเรียน Phase 2
- **ต่อไป:** Phase 6 เปลี่ยนผู้เรียกเดียวให้ import ตรง lib/overlay/* แล้วลบ shim bubbleInteraction.ts — ปิดแผนแยก bubbleInteraction

## แผนแยก bubbleInteraction — Phase 4 แยก resize chrome เป็น handles + toolbar (poteto-mode, refactoring playbook) — 2026-11-23

### Status: **push แล้ว** commit `019611b` (CI `45051443976` success ทั้ง Frontend+Backend) — wireBubbleResizeChrome (997 บรรทัด) ถูกตัดเป็น composer ~16 บรรทัด lib/overlay/* มี 13 โมดูลแล้ว เหลือ Phase 5 (bubbleMove) กับ Phase 6 (ลบ shim)

- **bubbleResizeHandles.ts (618 บรรทัด):** drag geometry ทั้งชุด rotate/scale/width/move + rAF width previews + undo/redo ครบทุก id — deps 15 ฟิลด์ คืน { chromeHandles } ให้ toolbar ใช้ anchor; substitution เดียวคือ adj → state.adj 12 จุด (lookbehind กัน state.adj และ adjSx ปลอดภัย)
- **bubbleToolbar.ts (464 บรรทัด):** floating toolbar (A-/A+/แก้ไข/italic/tilt/warp/bw-contrast/ลบ) + positionChromeControls + setChromeVisible + chromeControlsByWrapper.set จบด้วยการลงทะเบียน {toolbar, handles, position, setVisible} เหมือนเดิม — deps 17 ฟิลด์ รับ chromeHandles จาก handles ผ่าน composer
- **composer ใน bubbleInteraction.ts:** wireBubbleResizeChrome แค่ spread deps ให้ทั้งสอง factory (เติม cancelDragPreviews และ chromeControlsByWrapper จาก chrome facade) และคง return { toggleBubbleItalic, applyBubbleRotationAndSlant } จาก styleActions เดิม ผู้เรียกและ BubbleResizeChromeDeps ไม่เปลี่ยน effectiveTarget ไม่ forward เพราะยูนิตใหม่ไม่ใช้ (จาก inventory 0 จุด)
- **เก็บกวาด:** ลบ import ใน bubbleInteraction 12 ชื่อที่ตาม body ย้ายบ้าน (eslint 0 warning ทั้ง 3 ไฟล์ที่แตะ)
- **พิสูจน์:** tsc 0 / eslint 0 / ชุดครอบคลุม 175 ไฟล์ **1611 เคสเขียว** / เต็มชุด **2394 ผ่าน 0 ล้ม** = baseline / madge gate overlay เขียว (เหลือวงจรเก่า 2 วงจรนอกแผน) / CI success
- **ต่อไป:** Phase 5 ย้าย wireBubbleSelectionAndMove → bubbleMove.ts → Phase 6 ลบ shim (ผู้เรียกเดียว) — smoke checklist interaction ยังรอผู้ใช้ทดสอบมือ

## แผนแยก bubbleInteraction — Phase 3 ตัด late-binding ด้วย style actions (poteto-mode, refactoring playbook) — 2026-11-23

### Status: **push แล้ว** commit `b16cfdb` (CI รอยืนยันตอนจด) — phase เดียวของแผนที่เปลี่ยน wiring: วงจร late-binding เดิม (keyboard wrappers ปิด over ตัวแปร declare ทีหลัง) หายทั้งก้อน lib/overlay/* มี 11 โมดูลแล้ว

- **ของที่ย้าย:** toggleBubbleItalic + applyBubbleRotationAndSlant ออกจาก wireBubbleResizeChrome ไป `lib/overlay/bubbleStyleActions.ts` เป็น `createBubbleStyleActions(deps)` — deps เพียง 5 ฟิลด์ (bubble/state/onBubblesMutated/renderBubble/saveAdjustment) คืน { toggleBubbleItalic, applyBubbleRotationAndSlant, registerItalicButton }
- **กลไก registration ที่ผมเสริมจาก verdict:** syncItalicBtnStyle อ้าง italicBtn ที่สร้างทีหลังใน toolbar จึงให้ actions ถือ `italicButtonEl` เป็น state และคืน `registerItalicButton(btnEl)` ให้ resize chrome เรียกหลังสร้างปุ่ม — late-binding ที่เหลือเป็นทางเดียวและชัดเจน; orchestrator สร้าง styleActions ก่อนเรียกทั้งสอง factory แล้วส่ง reference เดียวกัน
- **การเปลี่ยน wiring ใน orchestrator:** deferred wrappers + getCurrentRotation getter ถูกลบ (บรรทัด 794-799 เดิม); keyboard ใน selection factory อ่าน rotation ผ่าน sharedState.currentRotation และเรียก styleActions ตรง; selection deps ลดลง 3 ฟิลด์, resize deps เพิ่ม styleActions, resize factory คง return helper เดิมเพื่อคุม API
- **พิสูจน์:** tsc 0 / eslint hook warnings เดิม 6 + baseline 2 / เทสต์ครอบคลุม 343 เคส (1 ล้ม = SettingsModalGeminiCatalog contention ผ่านเดี่ยว 6/6 และผ่านเต็มชุด) / เต็มชุด **2394 ผ่าน 0 ล้ม** / madge gate overlay เขียว
- **ต่อไป:** Phase 4 แยก resize chrome เป็น bubbleResizeHandles.ts + bubbleToolbar.ts → Phase 5 bubbleMove.ts → Phase 6 ลบ shim

## แผนแยก bubbleInteraction เริ่มแล้ว — Phase 0+1+2 ลงแล้ว (poteto-mode, refactoring playbook) — 2026-11-22

### Status: **push แล้ว** commit `70b65d1` (CI รอยืนยันตอนจด) — แผนจาก Downloads/split-plan.md (baseline `2f700a0` ตรวจตัวเลขตรงทุกข้อ) เริ่มทำ Phase 0+1+2 เหลือ Phase 3 (style actions ตัด late-binding) / 4 (resize+toolbar) / 5 (move) / 6 (ลบ shim)

- **Phase 0 (guardrails):** baseline เต็มชุด **2394 ผ่าน 0 ล้ม** ที่ `2f700a0` / smoke checklist สำหรับ interaction (เลือก bubble, ลาก 3 ชนิด, คีย์บอร์ด, toolbar, สลับหน้า) กำหนดไว้ใช้ซ้ำทุก phase จากแผนข้อ 6 / wiring diagram ปัจจุบัน = orchestrator → selectionChrome → move (keyboard deps) ⇄ resizeChrome (toggle/apply) ผ่าน deferred wrapper ที่ปิด over ตัวแปร declare ทีหลัง
- **Phase 1:** types 4 ตัว (BubbleChromeControls/SelectedBubbleBridge/SelectionChromeDeps/SelectionChromeHandle) → `lib/overlay/interactionTypes.ts` (leaf type-only) + overlayCleanups registry + pruneOverlayCleanups → `lib/overlay/overlayLifecycle.ts`; bubbleInteraction re-export คืนทั้งหมด ผู้เรียกไม่ต้องแก้
- **Phase 2:** createSelectionChrome ย้ายคำต่อคำ → `lib/overlay/selectionChrome.ts` (146 บรรทัด deps 4 ฟิลด์) import overlayCleanups จาก lifecycle ตรง; orchestrator รวม 2 import statement ของ bubbleInteraction เป็น 1 ตามงานเก็บกวาดของแผน
- **พิสูจน์:** tsc 0 / eslint เหลือ baseline 2 warnings / เทสต์ชุดเกี่ยว 327 เคสเขียว (colorMatching+workspace+translation ย่อย) / เต็มชุด **2394 ผ่าน 0 ล้ม** / madge gate overlay เขียว / ตอนผ่าจอบพบจุดแก้ตัวเอง: Edit แรกแทนแค่บรรทัดเปิดฟังก์ชันทิ้ง body ค้าง 133 บรรทัด — จับได้ด้วยอ่านขอบเขตซ้ำแล้วลบด้วย node line-range ตรงจุด
- **ต่อไป:** Phase 3 สร้าง `createBubbleStyleActions` (toggleBubbleItalic + applyBubbleRotationAndSlant + กลไก registration ให้ toolbar ลงทะเบียน sync function ของปุ่ม italic/warp — แก้จุดที่แผนมองข้าม: syncItalicBtnStyle อ้าง italicBtn ที่สร้างทีหลัง style actions) แล้วค่อยแยก resize/toolbar/move

## ซีรีส์ตัด index signature จบ (poteto-mode, refactoring playbook) — 2026-11-22

### Status: **push แล้ว** commit `f230559` (CI รอยืนยันตอนจด) — TranslatedBubble + OverlayTextStyle ไม่มี `[key: string]: unknown` แล้ว ฟิลด์ metadata ทั้งหมดประกาศชัด 26 ฟิลด์ ตาม DoD "TranslatedBubble ไม่มี index signature" ของแผนครบ

- **วิธีทำตามกลุ่มฟิลด์ของแผน:** ตัด signature → เก็บ 266 errors → จัดกลุ่มด้วย `grep "Property '...'"` พบ 4 กลุ่ม (1) ฟิลด์จริงที่ lib อ่าน/เขียน: id (string|number), styleCategory, needsReview/isLowConfidence/confidence, writingMode/sourceRotation (2) payload alias ของ LLM ที่ nearbyStyleFallback/bridge ใช้: แฟล็ก sfx/narration/subtitle/overlay ทั้ง 10 รูปแบบ + category candidates 7 แบบ (3) payload text alias: text/translation/translated_text/originalText (4) fixture identity: bubble_id/page_num/detected_language/box_2d/isDoubleBubble — ทุกกลุ่มประกาศใน TranslatedBubble พร้อมคอมเมนต์ที่มา
- **ข้อยกเว้นเดียวที่แก้ในเทสต์แทนการประกาศ:** useWorkspaceTextActions ใช้ literal `x/y/w/h` เป็น geometry ก่อนเรียก transform — เป็นพิกัดก่อนสร้าง ไม่ใช่ของ domain จึง cast `as unknown as TranslatedBubble` (สอดคล้อง principle-boundary-discipline)
- **พิสูจน์:** tsc 0 โดยไม่มี index signature / eslint สะอาด / เต็มชุด **2394 ผ่าน 0 ล้ม** / madge gate เขียว
- **ต่อไป:** เหลือข้อเดียวของ DoD คือ manual smoke checklist ของ Phase 5 (รอผู้ใช้ทดสอบมือ) และการลบ shim ทีละกลุ่มเมื่อต้องการ (135 ผู้เรียก ตามดุลยพินิจแผนยังไม่คุ้ม)

## CI fix: madge gate ยึด overlay เท่านั้น (poteto-mode, refactoring playbook) — 2026-11-22

### Status: **push แล้ว CI เขียวยืนยัน** commit `7ef7333` run `45041939775` success (5m28s) — บทเรียน: `madge --circular` exit 1 เมื่อเจอวงจรใด ๆ รวมวงจรเก่า 2 วงจรนอกแผน ทำ gate แรกแดงทันที (run 45041618865 fail 1m52s) แก้ด้วย step ที่รายงาน `|| true` แล้ว grep -qi "overlay" ค่อย exit 1 เฉพาะวงจร overlay

## Phase 6 ลงแล้ว — แผน refactor translationOverlay ปิดครบ (poteto-mode, refactoring playbook) — 2026-11-22

### Status: **push แล้ว** commit `c0e3818` (CI รอยืนยันตอนจด) — **แผน 7 เฟสจบทั้งหมด** translationOverlay = orchestrator 846→~890 บรรทัด (เพิ่ม interface+overload) จากเดิม 4,460 และ lib/overlay/* 10 โมดูลคือโครงสร้างถาวร

- **6a options object:** applyTranslationOverlay เปลี่ยนเป็น `ApplyTranslationOverlayOptions` เป็น signature หลัก + **deprecated positional overload คงไว้ให้ 49 ไฟล์เทสต์เดิมเรียกได้ทันที** (ตามคำว่า "คง wrapper เดิมไว้ชั่วคราว" ของแผน); hook ย้ายครบ 8 จุดเรียกเป็น options และส่ง `reviewApiKeyProvider` อ่าน gemini_api_key ที่ hook (boundary) — ปิด nit สุดท้ายของ audit 5.4; `setTranslationResult` พิสูจน์ว่า body ไม่เคยใช้จริง (vestigial param) จึงตัดจาก destructure แต่คงใน interface เพื่อไม่ให้ผู้เรียกพัง
- **6b import กลางไฟล์:** พิสูจน์แล้วว่าจบตั้งแต่ Phase 3 (BUILTIN_CANVAS_FONT_VARS ย้ายไป canvasFont) ไม่มีงานเหลือ
- **6c madge เข้า CI:** เพิ่ม madge devDep + step `npx madge --circular --extensions ts,tsx lib` ใน frontend job หลัง lint — 2 วงจรที่เหลือเป็นงานเก่านอกแผน (cleaning + translation) จะแดงถ้าวงจร overlay กลับมา
- **6d index signature ตามกติกาแผน:** ทดลองตัด `[key: string]: unknown` จริง → **266 tsc errors กระจาย 12+ ไฟล์** (nearbyStyleFallback 19, bubbleLayoutOptimizer tests 31 ฯลฯ) = งานแยก PR ย่อยตามกลุ่มฟิลด์ตามที่แผนกำหนด ไม่ใช่ PR เดียว — กู้คืนไฟล์และจด survey ไว้ขอเกตผู้ใช้ก่อนเริ่มซีรีส์ย่อย
- **shim:** คง re-export บาง ๆ ไว้ ตามดุลยพินิจของแผนเอง ("ตัดสินจากจำนวนผู้เรียกที่เหลือ" = 135 ไฟล์ มากเกินคุ้มลบใน PR เดียว) — เมื่อไรจะลบ = ตอนไล่ผู้เรียกชี้ lib/overlay/* ตรงแบบทีละกลุ่ม
- **พิสูจน์:** tsc 0 / eslint เหลือ hook warnings เดิม 6 + baseline 2 / เทสต์ครอบคลุม 16 ไฟล์ **229 เคสเขียว** / เต็มชุด **2394 ผ่าน 0 ล้ม** / madge 2 วงจรเดิม
- **วิกฤตกลางทางที่แก้แล้ว:** hook เรียก options แต่ 20 ไฟล์เทสต์ vi.mock แบบ positional → **97 เคสล้ม** — แก้ด้วย codemod node script normalize 21 mock factory (`async(firstArg, ...restArgs)` + destructure ทั้งสอง shape) + แก้มือ 13 assertion จุด (call[1]→call[0].viewMode, call[9]→call[0].targetLanguage, ?.[0]→?.[0].bubbles, toHaveBeenCalledWith เป็น object shape + เติม reviewApiKeyProvider ที่มองข้าม 3 จุด) + เก็บ syntax ที่ codemod ใส่วงเบล้นซ้ำ 2 จุด (sourceSize `}))}` กับ `async ((`)
- **ค้าง/เปิด:** ซีรีส์ตัด index signature แยกตามกลุ่มฟิลด์ (266 errors, รอเกต) / ลบ shim เมื่อไล่ผู้เรียกตรงทีละกลุ่ม / manual smoke checklist ของ Phase 5 ยังรอผู้ใช้ทดสอบมือ

## Phase 5 เสร็จสมบูรณ์ 7/7 ยูนิต (poteto-mode, refactoring playbook) — 2026-11-22

### Status: **push แล้ว** commit `e77bff9` (CI รอยืนยันตอนจด) — translationOverlay เหลือ **846 บรรทัดจากเดิม 4,460 (−81%)** เหลือเพียง orchestrator + sharedState wiring + export dispatch + paint ตัวประกอบ ตามเป้า orchestrator ≤300 ของแผนเกือบถึงแล้ว งานเหลือคือ Phase 6

- **5.2b-iii ที่ลง:** resize handles ทั้งชุด (rotate/scale/width/move + bitmap corner preview + pinScaleAnchor + widthGeometryForDrag + rAF preview + undo/redo ครบทุก id), floating toolbar (A-/A+/แก้ไข/italic/tilt/warp/bw-contrast/ลบ), toggleBubbleItalic + applyBubbleRotationAndSlant ย้ายบ้าน, positionChromeControls (compact padding + chromeScale zoom logic) + setChromeVisible + chromeControlsByWrapper.set → `wireBubbleResizeChrome(deps)` ใน bubbleInteraction.ts คืน { toggleBubbleItalic, applyBubbleRotationAndSlant }
- **โครงร่วม:** BubbleRenderSharedState เพิ่ม accessor currentRotation + widthSelectionPreview (visibleSelection ใน paint ยังอ่าน widthSelectionPreview ผ่าน accessor จึง sync กับ handler ที่ย้ายไป); 5.2b-i keyboard wrapper (`() => { toggleBubbleItalic(); }`) ยังปิด over ตัวแปรที่ declare ทีหลังจุด wiring — ปลอดภัยเพราะ TDZ ประเมินตอน keypress ไม่ใช่ตอน wiring; resize factory รับ openLiveEditor/deleteBubbleWithUndo/adjustBubbleFontSize จาก return ของ selection factory = ลำดับ wiring ไม่วนกลับ
- **พิสูจน์:** tsc 0 (จับ import BubbleProportionalLayout ผิดที่ 2 รอบ แก้เป็นชี้ overlayTypes ตรง) / eslint เหลือ baseline 2 warnings เก็บ import กำพร้า 16 ชื่อ (undoManager/manualSourceSizing/rotateLocalPoint/applyBwContrastModeToBubble/BwContrastMode/WarpConfig group/layoutBubbleAtFixedFont/measureBubbleRenderFit/minimumBubbleWidthAtFixedFont/sourceGeometry pair/cancelDragPreviews) / เทสต์ครอบคลุม 16 ไฟล์ **229 เคสเขียว** / เต็มชุด **2392/2392** / madge ยัง 2 วงจร
- **สรุป Phase 5 (7 ยูนิต):** 5.4 qualityReviewActions `7e47026` → 5.3 bubbleEditor `a144dcd` → 5.1 bubbleRenderer `97c655f` → 5.2a createSelectionChrome `820aee8` → 5.2b-i selectionAndMove `0bad2ad` → 5.2b-ii-a keyboard `78dc296` → 5.2b-iii resizeChrome `e77bff9` — applyTranslationOverlay เหลือหน้าที่หา container → generation guard → จัดข้อมูล → เรียก factories → คืนผล ตามเป้า Phase 5 ของแผนเป๊ะ
- **ต่อไป: Phase 6 ปิดแผน** = ตัด index signature ทีละกลุ่มฟิลด์ (สำรวจผู้ใช้ก่อน) + เปลี่ยนพารามิเตอร์ 11 ตัวเป็น options object (จุดที่ hook ส่ง reviewApiKeyProvider จริง) + ย้าย import กลางไฟล์ขึ้นบน + ลบ shim re-export เมื่อผู้เรียกทั้งหมดชี้โมดูลใหม่ (135 ไฟล์) + ใส่ madge --circular เข้า CI

## Phase 5.2b-iii survey เสร็จ — แผนที่ deps พร้อมผ่า (poteto-mode, refactoring playbook) — 2026-11-22

### Status: **ไม่มีโค้ดเปลี่ยนในรอบนี้** tree สะอาดที่ `78dc296` — อ่าน survey ครบ 769-1452 แล้ว แต่บริบทไม่พอผ่าตัดอีก ~700 บรรทัด (1452-1830) + เขียน factory ~1,100 บรรทัดได้อย่างปลอดภัย จึงหยุดส่งมอบแผนที่แทนการรื้อครึ่ง ๆ (ประโยคความเสี่ยงของแผนเอง: ย้ายครึ่ง = leak/overlay ซ้อน)

- **แผนที่ 5.2b-iii (บรรทัดปัจจุบัน):** if(viewMode!=="offscreen") เปิด 739 ปิด ~1826; dblclick 774-777 (อยู่ paint ได้); handlesConfig 781-815; handle creation + mouseenter/leave 817-843; state locals ของ drag (rStartX/rInitBx../scaleDragSnapshot) 844-866; pinScaleAnchor 867-878 (ใช้ rotateLocalPoint + currentRotation + textSelection + currentB*); widthGeometryForDrag 880-897; handle pointerdown 899-1013 (ย่อ snug width, rDragTargetFs, resizeDragActive=true, widthSelectionPreview=true, minimumBubbleWidthAtFixedFont); applyPointerMove 1018-1141 (rotate/width/scale/move 4 ทาง + scale bitmap preview + pinScaleAnchor + page-constraint rollback); cancelPendingWidthPreview/flush 1143-1163; pointermove 1165-1187; pointerup 1189-1309 (unchangedScale restore, floorBase, manualSourceSizing, userTextSpace, undo/redo ครบ); pointercancel 1311-1334; chromeHandles.push + append 1336-1338; toolbar 1341-1502 (createToolBtn + ปุ่ม A-/A+/แก้ไข/ลบ); toggleBubbleItalic 1503-1538; applyBubbleRotationAndSlant 1539-1671; positionChromeControls 1672-1809; setChromeVisible 1810-1818; chromeControlsByWrapper.set 1819-1825; ปิด if 1826
- **deps catalog ที่ catalog แล้ว:** sharedState ครบ (currentB*/currentRotation ผ่าน getter เพิ่ม, textSelection เขียน 1113/1123/1213/1330, resizeDragActive, floorBase, manualMinHeightPx, adj, adjSx, renderedFontSize, textLayoutOverflow?), widthSelectionPreview = let ระดับ per-bubble ที่ยังไม่เคย catalog (decl หาด้วย grep ก่อนผ่า!), textStyleRef/ts/wordWrapLocale/effectiveTarget, iw/ih, updateBubbleFrame, renderBubble (เรียกแบบ `renderBubble(id === "scale" ? ih : undefined, 1, widthLayoutPreview)`), rotateLocalPoint + SelectionRect (textSelectionBounds), snapRotationToRightAngle (sourceGeometry — import เพิ่มใน bubbleInteraction ปลอดภัย leaf), layoutBubbleAtFixedFont/minimumBubbleWidthAtFixedFont/measureBubbleRenderFit (bubbleTextFit ✓ มีอยู่แล้วบางส่วน), manualSourceSizing ✓, openLiveEditor/deleteBubbleWithUndo/adjustBubbleFontSize (คืนจาก 5.2b-i), chrome facade, onBubblesMutated, isStaleOverlay, undoManager ✓
- **ลำดับ wiring ที่ออกแบบไว้:** toggleBubbleItalic/applyBubbleRotationAndSlant ย้ายบ้านพร้อมก้อนนี้ → paint ประกาศ `let toggleBubbleItalicFn/applyBubbleRotationAndSlantFn: ... | null = null` ก่อน wiring 5.2b-i, wiring 5.2b-i คง deferred wrapper (null-guarded), wiring 5.2b-iii คืน helpers แล้ว paint assign เข้า Fn lets — ไม่มี circular ordering; ปุ่ม A-/A+ เรียก adjustBubbleFontSize ผ่าน dep จาก 5.2b-i return
- **ประมาณการงานรอบหน้า:** อ่านเพิ่ม 1452-1830 (~380) + เขียน wireBubbleResizeChrome(deps) ~1,100 บรรทัด (สับ state.currentB*/state.currentRotation(ผ่าน setter เพิ่ม? ปัจจุบัน BubbleRenderSharedState ไม่มี currentRotation — ต้องเพิ่ม accessor คู่หนึ่ง + widthSelectionPreview อาจเพิ่มเข้า state ด้วย) + wiring + gates ~เท่ายูนิต 5.1
- **หมายเหตุ:** BubbleRenderSharedState ต้องเพิ่ม currentRotation get/set และอาจเพิ่ม widthSelectionPreview get/set; 5.2b-i keyboard ใช้ getter อยู่แล้วเปลี่ยนเป็น state.getCurrentRotation ได้ภายหลัง

## Phase 5.2b-ii-a keyboard/font-size ลงแล้ว (poteto-mode, refactoring playbook) — 2026-11-22

### Status: **push แล้ว** commit `78dc296` (CI รอยืนยันตอนจด) — translationOverlay เหลือ **1,877 บรรทัด** เหลือ 5.2b-iii (resize handles + chrome factory ~1,046 บรรทัด) ก้อนสุดท้ายของ Phase 5

- **ของที่ย้าย:** keydown handler ครบทุกปุ่ม (Enter แก้ไข, +/- ขนาดฟอนต์, i ตัวเอียง, q/e/0 หมุน, Delete ลบ, Escape ยกเลิกเลือก, ลูกศรเลื่อน/ย่อ-ขยายพร้อม undo) + adjustBubbleFontSize (พร้อม undo/redo snapshot ทุกฟิลด์) ย้ายคำต่อคำเข้า wireBubbleSelectionAndMove ซึ่งคืน adjustBubbleFontSize เพิ่ม เพราะปุ่ม +/- ใน chrome (ยังอยู่ paint) เรียกต่อ
- **จุดเสี่ยงที่จัดการ:** toggleBubbleItalic/applyBubbleRotationAndSlant ประกาศทีหลังจุด wiring (อยู่ในก้อน chrome ที่ย้ายรอบหน้า) การส่งค่าตรงจะโดน TDZ จึงส่งเป็น deferred wrapper `() => { toggleBubbleItalic(); }`; currentRotation ส่งผ่าน getter `getCurrentRotation()`; deps เพิ่ม textStyle/textStyleRef/targetLocale สำหรับ logic ฟอนต์
- **พิสูจน์:** tsc 0 / eslint เหลือ baseline 2 warnings เก็บ import กำพร้า 2 ชื่อ (resolveBubbleFontFamily ใส่เผื่อ, setSelectedBubble ย้ายบ้านหมด) / เทสต์ครอบคลุม 16 ไฟล์ **229 เคสเขียว** / เต็มชุด 1 fail = `productionLauncher` (spawn บริการจริง รอเวลา — ไม่เกี่ยว overlay) รันเดี่ยว **3/3 ผ่านใน 3.2s** = contention noise / madge ยัง 2 วงจร
- **ต่อไป:** 5.2b-iii resize handles + chrome factory (~1,046 บรรทัด ยูนิตสุดท้ายของ Phase 5 — toggleBubbleItalic/applyBubbleRotationAndSlant ย้ายบ้านพร้อมก้อนนี้แล้ว wrapper ใน wiring เปลี่ยนเป็นส่งตรงได้) → Phase 6 รัด type + options object + ลบ shim + madge เข้า CI

## Phase 5.2b-i drag/select/bridge ลงแล้ว + sharedState ใช้ร่วม (poteto-mode, refactoring playbook) — 2026-11-22

### Status: **push แล้ว** commit `0bad2ad` (CI รอยืนยันตอนจด) — translationOverlay เหลือ **2,096 บรรทัด** เหลือ 5.2b-ii (keyboard + resize handles + chrome factory ~1,170 บรรทัด) เป็นก้อนสุดท้ายของ Phase 5

- **ของที่ย้าย:** mouseenter/leave + drag handlers ทั้งชุด (pointerdown/move rAF/up/pointercancel/lostpointercapture + move-undo) + openLiveEditor + deleteBubbleWithUndo + inspector bridge (applyUpdates/reanalyzeColor) + focus listener ย้ายคำต่อคำไป `wireBubbleSelectionAndMove(deps)` ใน bubbleInteraction.ts คืน { openLiveEditor, deleteBubbleWithUndo } ให้ paint (dblclick/keydown/chrome ยังเรียกผ่านชื่อเดิม)
- **โครงร่วมสำคัญ:** ยก accessor state object ออกจาก renderBubble wrapper ขึ้นเป็น `sharedState` ตัวเดียวต่อ bubble — renderer เขียนผ่าน state accessors และ drag handlers ที่ย้ายไปแล้วก็เขียนผ่าน object เดียวกัน = ทั้งสองฝั่ง mutate local เดิมของ paint จริง ๆ (จุดรวมของทั้งแผน); ยืนยันก่อนย้ายว่า colorMatching สามโมดูลที่ bridge ใช้ (canvasSampler/sampleTextColors/nearbyStyleFallback) เป็น type-only หรือไม่ย้อน import จึงไม่เกิดวงจร
- **พิสูจน์:** tsc 0 / eslint เหลือ 2 warnings (baseline เดิม) เก็บ import กำพร้า 3 ชื่อ (openBubbleLiveEditor/selectedBubbleBridgeByWrapper/getSelectedBubble ย้ายบ้าน) / เทสต์ครอบคลุม 16 ไฟล์ **229 เคสเขียว** / เต็มชุด **2392/2392** / madge ยัง 2 วงจร
- **ต่อไป:** 5.2b-ii keyboard + resize handles + chrome factory (ใช้ sharedState + facade เดิมเป็น deps — ไม่ต้องรื้อ) → Phase 6 รัด type + options object + ลบ shim + madge เข้า CI

## Phase 5.2a selection/chrome/lifecycle ลงแล้ว (poteto-mode, refactoring playbook) — 2026-11-22

### Status: **push แล้ว** commit `820aee8` (CI รอยืนยันตอนจด) — Phase 5.2 แบ่ง 2 commit กันความเสี่ยง: กลไก listener/cleanup ย้ายทั้งชุดจบใน 5.2a นี้แล้ว เหลือ pointer handlers (drag/resize/keyboard) เป็น 5.2b ยูนิตสุดท้ายจริง ๆ

- **ของที่ย้าย (ทั้งชุดตามกติกา "ห้ามแยกครึ่ง"):** selection state (selectedBubbleWrapper + setSelectedBubble), chromeControlsByWrapper + BubbleChromeControls type, selectedBubbleBridgeByWrapper + SelectedBubbleBridge type, cancelDragPreviews, chrome-sync loop + MutationObserver/ResizeObserver, document-level pointer/key listeners + detachDocumentListeners + การลงทะเบียน overlayCleanups + _cleanupListeners DOM contract + pruneOverlayCleanups → `lib/overlay/bubbleInteraction.ts` เป็น `createSelectionChrome(deps)` คืน facade { maps, setSelectedBubble, getSelectedBubble, scheduleChromeSync, cancelDragPreviews }
- **กลเม็ดกัน behavior change:** scheduleChromeSyncRef ยังคง assignment หลังวง bubble loop เหมือนเดิม (ตอนรอบแรก ref = null ทำให้ `scheduleChromeSyncRef?.(4)` ระหว่าง loop เป็น no-op ต้องรักษาไว้) และ offscreen mode ไม่ attach listeners/ไม่ลงทะเบียน cleanup เหมือนเดิม; paint แทน selectedBubbleWrapper reads 2 จุดด้วย getSelectedBubble() ที่เหลือผ่าน facade โดยไม่แตะเลย
- **พิสูจน์:** tsc จับ TS2721 (เรียก nullable ใน callback) แก้ด้วย scheduleChromeSyncNow const ในบล็อกแล้วผูก facade / eslint 0 warning / เทสต์ครอบคลุม 16 ไฟล์ **229 เคสเขียว** / เต็มชุด **2392/2392** / madge ยัง 2 วงจร / translationOverlay เหลือ **2,343 บรรทัด**
- **ต่อไป:** 5.2b pointer handlers (drag/dblclick/keydown/resize handles/chrome factory — ใช้ facade เดิมเป็น deps ไม่ต้องรื้อ) → Phase 6 รัด type + options object + ลบ shim + madge เข้า CI

## Phase 5 ยูนิตสาม bubbleRenderer ลงแล้ว (poteto-mode, refactoring playbook) — 2026-11-22

### Status: **push แล้ว** commit `97c655f` (CI รอยืนยันตอนจด) — Phase 5 คืบ 3/4 ยูนิต (5.4 + 5.3 + 5.1) translationOverlay เหลือ **2,480 บรรทัด** จากเดิม 4,460 (ลด 44%)

- **ของที่ย้าย:** renderBubble ทั้งฟังก์ชัน (~582 บรรทัด) ย้ายคำต่อคำไป `lib/overlay/bubbleRenderer.ts` เป็น `renderBubbleContent(deps, availableHeight?, snapshotScale?, widthLayoutPreview?)` — ประเด็นออกแบบสำคัญคือ drag/resize/keyboard handler แชร์ตัวแปร per-bubble แบบ let กับ renderer จึงส่งผ่าน **accessor-backed state object** (`BubbleRenderSharedState`: currentBx/By/Bw/Bh, currentIsItalic, manualMinHeightPx, adj, layoutOverflow, resizeDragActive, floorBase, textSelection, textLayoutOverflow, renderedFontSize, scriptNotice, sourceFontLoaded) ที่ paint สร้างด้วย get/set ครอบ local เดิม — ทั้งสองฝั่งยัง mutate ตัวแปรเดียวกัน ไม่มี copy เหลื่อม (ยืนยัน reassignment ข้ามขอบเขตด้วย grep ก่อนออกแบบ: drag 1420+, keyboard 1584/1729+, resize 2058+)
- **ย้ายบ้านตามผู้บริโภคเดียว:** isUsableLayoutSnapshot + LAYOUT_SNAPSHOT_MAX_LINES + canvasShadowColor + WidthLayoutPreview ย้ายเข้า bubbleRenderer.ts (grep ยืนยัน renderBubble เป็นผู้ใช้เดียวหลัง editor ย้ายไปก่อนหน้า); paint เหลือ thin wrapper ~55 บรรทัดที่ประกอบ deps + accessor object; เก็บ import กำพร้า 24 ชื่อรวมทั้ง WarpEffectType ตัวเดิม
- **พิสูจน์:** tsc 0 / eslint **เหลือ 2 warnings** (ดีขึ้นจาก baseline 3 เพราะ WarpEffectType import ที่ไม่ใช้หายไปพร้อมการ prune — ไม่ใช่ regression) / เทสต์ครอบคลุม 16 ไฟล์ **229 เคสเขียว** / เต็มชุด **2392/2392** / madge ยัง 2 วงจร
- **บทเรียน:** (1) ระวังเขียน garbage ตอน Write ยาว รอบแรกใส่ label-block ไร้ความหมาย + ลืม import hasBrokenThaiLineBreak + ลืม wrapper ใน deps จับได้ทันทีก่อนรันเพราะทบทวนไฟล์ที่เขียนเองเสมอ (2) Edit ใหญ่ 582 บรรทัด match สำเร็จรอบเดียวเพราะอ่านมาสดใน turn เดียวกัน — ห้ามอ่านทิ้งไว้ข้าม turn แล้วเผลอเชื่อว่ายังตรง
- **ต่อไป:** 5.2 bubbleInteraction ยูนิตสุดท้ายของ Phase 5 (drag/resize/rotate/keyboard/chrome + document listeners + _cleanupListeners + generation WeakMap — ทั้งก้อนเดียวห้ามแยกครึ่ง) → Phase 6 รัด type + options object + ลบ shim + madge เข้า CI

## Phase 5 ยูนิตสอง bubbleEditor ลงแล้ว (poteto-mode, refactoring playbook) — 2026-11-22

### Status: **push แล้ว** commit `a144dcd` (CI รอยืนยันตอนจด) — Phase 5 คืบ 2/4 ยูนิต (5.4 + 5.3) ไฟล์ลดเหลือ 3,076 บรรทัดจากเดิม 4,460

- **ของที่ย้าย:** openLiveEditor ทั้งฟังก์ชัน (textarea + commit/cancel พร้อม undo transaction + script-warning actions + review panel ครบทุกปุ่ม + AI-suggestion) ย้ายคำต่อคำไป `lib/overlay/bubbleEditor.ts` เป็น `openBubbleLiveEditor(deps)` — deps = { bubble, wrapper, tlContainer, chromeRoot, chromeControls, pageWidth/Height, getCurrentRect (getter สดกัน stale ตอน drag), effectiveTarget, reviewApiKeyProvider, onBubblesMutated, renderBubble, saveAdjustment, setActiveEditorPosition }; paint เหลือ thin wrapper 19 บรรทัด และจุดเรียกเดิม 3 จุด (dblclick/keyboard/chrome button) ไม่ถูกแตะ; handoff ตำแหน่ง editor ไป resize handler ยังทำงานผ่าน setter เดิม
- **เทคนิคที่ทำให้ย้ายปลอดภัย:** destructure `bubble: b` ที่หัวฟังก์ชันเพื่อให้เนื้อเดิมอ้าง `b.` ได้คำต่อคำโดยไม่ต้อง rename ~60 จุด; แทน closure ref เฉพาะ 6 กลุ่ม (chromeControls/chromeRoot/tlContainer/page size/geometry getter/position setter); พิสูจน์ก่อนย้ายว่า undoManager/languagePolicy/translation-qualityReview ไม่ย้อน import translationOverlay (grep) จึงไม่เกิดวงจร
- **พิสูจน์:** tsc 0 / eslint เซต warning เท่า baseline 3 ตัว / เก็บ import ที่ย้ายบ้าน 8 ชื่อ (guardQualityReview กลุ่ม qualityReview + TranslationReview + LANGUAGE_POLICY_VERSION + saveCustomAllowedThaiTokens + requestTranslationReview) / เทสต์ครอบคลุม 16 ไฟล์ **229 เคสเขียว** (เทสต์ DOM ของ editor/review panel ผ่าน thin wrapper = pin จริง) / เต็มชุด **2392/2392** / madge ยัง 2 วงจร
- **ต่อไป:** 5.2 bubbleInteraction (drag/resize/rotate/keyboard/chrome + document listeners + _cleanupListeners + generation WeakMap — ทั้งก้อนเดียวห้ามแยกครึ่ง ก้อนใหญ่สุดของ Phase 5) → 5.1 bubbleRenderer → Phase 6 รัด type + options object + ลบ shim + madge เข้า CI

## Phase 5 ยูนิตแรก qualityReviewActions ลงแล้ว + แผนที่ paint สำหรับยูนิตถัดไป (poteto-mode, refactoring playbook) — 2026-11-22

### Status: **push แล้ว** commit `7e47026` (CI รอยืนยันตอนจด) — Phase 5 ทำเป็นยูนิตย่อย 5.4 ก่อนเพราะโดดเดี่ยวสุด; ยูนิตหนัก 5.1/5.2/5.3 เริ่มรอบหน้าด้วย context เต็ม

- **5.4 ที่ลง:** ย้าย fetch `/api/translation-review` ทั้งก้อนไป `lib/overlay/qualityReviewActions.ts` เป็น `requestTranslationReview(sourceText, translatedText, targetLang, apiKeyProvider, repairMode)` คืน row/null (กิ่ง !res.ok เงียบเหมือนเดิม, error ทิ้งให้ catch ของ paint กลืนเหมือนเดิม); mutation ของ bubble/panel อยู่ใน paint ครบ; `applyTranslationOverlay` เพิ่มพารามิเตอร์ที่ 11 `reviewApiKeyProvider` default = การอ่าน localStorage แบบเดิม (พฤติกรรมเป๊ะ, ผู้เรียก 8 จุดใน useTranslation ไม่ต้องแก้) — grep ยืนยัน `gemini_api_key` และ `translation-review` หายจาก renderer แล้ว; การให้ hook ส่ง provider จริงเข้ามา = งานของ Phase 6 (options object ทำให้ 8 call site สั้นลง)
- **แผนที่ paint สำหรับยูนิตถัดไป (วัดจริงตอนหลัง 5.4):** ไฟล์เหลือ 3,475 บรรทัด; applyTranslationOverlay ที่ 197 → ~3460; paint closure เริ่ม ~256; กลุ่ม per-bubble render ~700-1400 (wrapper/canvas/selection/pointerdown 1421); editor+textarea ~1521-1930 (keydown 1925); review panel 1662-1907 (askAiReview 1798 ย้ายออกแล้ว, whitelist/accept/dismiss/restore ยังอยู่); dblclick 2078; keydown bubble 2186; resize handles 2392-2431; chrome buttons 2930; document-level pointerdown/keydown 3420-3433 + _cleanupListeners 3433; paintWhenReady 3453 — ยูนิต 5.3 (bubbleEditor) ต้องย้าย editor+review panel เป็นก้อนเดียวกับ textarea/renderBubble/updateReviewText เพราะผูกกันหนา; 5.2 (interaction) ต้องย้าย _cleanupListeners + overlayCleanups/overlayGenerations + detachDocumentListeners ทั้งชุดห้ามแยกครึ่ง
- **พิสูจน์:** tsc 0 / eslint เหลือ warning เดียวที่ไฟล์แตะ (WarpEffectType เดิม) / เทสต์ครอบคลุม 16 ไฟล์ **229 เคสเขียว** (เพิ่ม personaGuard) / madge ยัง 2 วงจร / npm test เต็มรอบแรก 1 fail = flaky ตัวเดิมของ repo รันซ้ำ grep FAIL ว่าง = เขียวหมด
- **บทเรียนซ้ำ:** ใช้ tail ตัดท้ายแล้วเสียรอบอีก ต่อไปจับชื่อด้วย `grep -E " FAIL |AssertionError"` ตั้งแต่แรกเสมอ (จดซ้ำเพราะยังพลาด)
- **ต่อไป:** Phase 5.3 bubbleEditor → 5.2 bubbleInteraction (ทั้งก้อน listener/generation) → 5.1 bubbleRenderer → Phase 6 รัด type + options object (จุดที่ hook ส่ง reviewApiKeyProvider จริง) + ลบ shim + madge เข้า CI

## Phase 4 refactor translationOverlay แยก export รูปสำเร็จ (poteto-mode, refactoring playbook) — 2026-11-22

### Status: **push แล้ว CI เขียว** commit `78b9575` — โมดูลย่อย lib/overlay/* ครบ 6 ไฟล์ (overlayTypes / bubbleTextFit / overlayAdjustmentStore / sourceGeometry / canvasFont / exportTranslatedImage) เหลือ translationOverlay = paint + listener/generation + snapshot validator เท่านั้น

- **ของที่ย้าย:** downloadTranslatedImage ทั้งฟังก์ชันคำต่อคำ → `lib/overlay/exportTranslatedImage.ts` — พิสูจน์ก่อนย้ายว่ามันสมบูรณ์ในตัว (DOM lookup + วาง canvas ภาพต้น/layer/bubble + JPEG 0.9 + return data-url) ไม่มีพึ่งพาภายใน translationOverlay เลย โมดูลใหม่จึง import ศูนย์; paint เรียกผ่าน import 2 จุด (บรรทัด 362/3554 เดิม) และ re-export คุมผู้ใช้เดิม (เทสต์ workspace/workflow/browser-helper ~10 ไฟล์)
- **พิสูจน์:** tsc 0 / eslint เซต warning เท่า baseline 3 ตัว / เทสต์ครอบคลุม 15 ไฟล์ **218 เคสเขียว** (เพิ่ม workspaceExportEligibility + exportManager + workspacePage) / madge ยัง 2 วงจร / npm test เต็ม `--silent` **2392/2392 เขียวหมด** รอบเดียวจบ
- **สังเกต:** ล้าง trailing whitespace 3 จุดตอนเขียนไฟล์ใหม่ (เดิมมีช่องว่างท้ายบรรทัด) — ความต่างเดียวของ diff นอกจากการย้ายที่อยู่
- **ต่อไป:** Phase 5 ผ่า paint ตัวใหญ่ (เสี่ยงสูงสุด ย้าย listener/generation/editor/review ทั้งก้อน ต้อง manual smoke checklist ตามแผน) → Phase 6 รัด type + options object + ลบ shim + madge เข้า CI

## Phase 3 refactor translationOverlay แยก pure functions ครบสำเร็จ (poteto-mode, refactoring playbook) — 2026-11-22

### Status: **push แล้ว CI เขียว** commit `ff4c628` — เหลือใน translationOverlay เฉพาะงานของนักวาดจริง ๆ (paint + listener/generation + snapshot validator + export ของ overlay) โมดูลย่อย lib/overlay/* ครบ 5 ไฟล์แล้ว

- **ของที่ย้าย (3 โมดูล):** (1) bubbleTextFit.ts เติมส่วนที่เหลือ getReadableMinimumFontSize / measureBubbleRenderFit / growBubbleFrameToFit / minimumBubbleWidthAtFixedFont (เปิด export เพราะ paint ยังกิน) / measureTextLinesWidth / AdaptiveBubbleLayout / fitTextInAdaptiveBubble (2) `sourceGeometry.ts` ใหม่ snapRotationToRightAngle + estimateSourceTextTiltAngle (pure pixel math, import ศูนย์) (3) `canvasFont.ts` ใหม่ resolveCanvasFontFamily + resolveBubbleFontFamily + CANVAS_FONT_VARS (next/font) ย้ายพร้อมคอมเมนต์เดิม
- **ของที่ตัดสินใจไม่ย้าย:** isUsableLayoutSnapshot + LAYOUT_SNAPSHOT_MAX_LINES + WidthLayoutPreview + canvasShadowColor + wordWrapLocaleOf อยู่กับ paint (ผู้เรียกเดียวคือ paint ตามแผน) — ไม่ขยายขอบเขตเกินแผน (principle-laziness-protocol)
- **ปลอดภัยยืนยันก่อนย้าย:** comicTypography + customFonts ไม่ย้อน import translationOverlay (grep), sourceTextSizeClient กิน estimateSourceTextTiltAngle ผ่าน re-export จึงไม่พัง, เทสต์เฉพาะทาง snapRotationToRightAngle.test.ts + SettingsModalFonts.test.tsx เข้าชุดครอบคลุม
- **พิสูจน์:** tsc 0 / eslint เซต warning เท่า baseline 3 ตัว (2 enableHyphenation ย้ายบ้านตามฟังก์ชันไป bubbleTextFit) / เทสต์ครอบคลุม 12 ไฟล์ **182 เคสเขียว** / madge ยัง 2 วงจร / npm test เต็ม **2392/2392 เขียวหมด** (รอบแรก grep จับคำ failed จากชื่อเทสต์ที่ผ่านกับ stderr จำลอง error-path — ไม่มี FAIL จริง ใช้ `--silent` ตัด noise ได้สรุปสะอาด)
- **บทเรียน:** grep `failed` จับ false positive จากชื่อเทสต์เอง ("failed original fetch aborts ZIP...") และ log จำลองของ error-path ต้องดูบรรทัด FAIL ตัวใหญ่หรือสรุปท้ายเท่านั้น `--silent` คือเพื่อนที่ดีที่สุดตอนรันเต็ม
- **ต่อไป:** Phase 4 (exportTranslatedImage — downloadTranslatedImage) → Phase 5 ผ่า paint (สุดท้าย เสี่ยงสูง ย้าย listener/generation ทั้งก้อน) → Phase 6 รัด type ลบ shim ใส่ madge ใน CI

## Phase 2 refactor translationOverlay แยก adjustment store สำเร็จ (poteto-mode, refactoring playbook) — 2026-11-22

### Status: **push แล้ว** commit `91aef3c` (CI run 44931194285 เฝ้าดูตอนจด) — ย้าย persistence คำต่อคำ คีย์/สคีมา localStorage ไม่แตะแม้บิตเดียว วงจร madge คงเดิม 2

- **ของที่ย้าย:** bubbleKeyOf + 7 ฟังก์ชัน store (readOverlayAdjustments / saveOverlayAdjustments / compactOverlayPageKey / readPageOverlayAdjustments / syncPageOverlayAdjustments / clearPageAdjustments / clearAllAdjustments) + ADJ_KEY + cached pair + คอมเมนต์ quota → `lib/overlay/overlayAdjustmentStore.ts`; translationOverlay re-export ทุกชื่อคุมผู้ใช้เดิม (readabilityScan, useBubbleOrganizeOrchestrator, เทสต์ 2 ไฟล์เฉพาะทาง)
- **ตัดสินใจสำคัญ:** bubbleKeyOf ย้ายไปอยู่กับ store (ไม่ใช่ overlayTypes เพราะ leaf ต้อง type-ล้วน, ไม่ค้างใน translationOverlay เพราะ store กินมัน = วงจร) — เหตุผลมันเป็น key-derivation ล้วนและ store คือผู้บริโภคหลัก, resolveTextStyle import กลับแบบ type-only (madge ข้าม) จึงปลอดภัยที่ store จะกิน cloneTextStyleProfile; generation guard WeakMap อยู่กับนักวาดตามเจ้าของ
- **พิสูจน์:** tsc 0 / eslint เซต warning เท่าเดิม 3 ตัว / เทสต์ครอบคลุมขยายเป็น 10 ไฟล์ **171 เคสเขียว** (เพิ่ม translationOverlayAdjust + translationOverlayAdjustments) / madge ยัง 2 วงจร / npm test เต็มรอบแรก 6 fail จาก 3 ไฟล์ (เครื่องหนัก setup/import บวม 233s/390s) รันซ้ำเหลือ 1 และตัวนั้น (`nextServer.integration` pairing token ยิง HTTP จริง) รันเดี่ยวผ่าน 5/5 ใน 6.7s = noise จาก contention ไม่ใช่ regression
- **บทเรียน:** pipe `tail -6` ตัดชื่อเทสต์ที่ล้มทิ้งหมด ต้องเก็บ log เต็มหรือ grep FAIL ตั้งแต่แรก (เสียเวลารันเต็ม 5 นาที 2 รอบฟรี); เทสต์ integration แบบ spin server จริงไวต่อโหลดเครื่อง ตีความ fail ต้องดู timing ประกอบ
- **ต่อไป:** Phase 3 ส่วนเหลือ (geometry/canvasFont/export) → Phase 4 → Phase 5 ผ่า paint (สุดท้าย เสี่ยงสูง) → Phase 6 รัด type + ลบ shim + madge เข้า CI

## เริ่มแผน refactor translationOverlay Phase 0+1 สำเร็จ (poteto-mode, refactoring playbook) — 2026-11-22

### Status: **push แล้ว CI เขียว** run 44929055138 บน `acac2a7` (ของฉัน = `1386b08` types / `a895b5f` fit core; แชตขนานวาง acac2a7 ทับแล้ว push รวดเดียว) — วงจร madge ใน lib/ ลดจาก 3 เป็น 2 และวงจรเป้าหมาย bubbleLayoutOptimizer > translationOverlay หายจริง

- **บริบท:** ผู้ใช้ส่งแผน refactor lib/translationOverlay.ts (ร่างโดย AI ภายนอกจาก GitHub API, baseline 4f8a17e) สั่ง "ดูว่าเป็นไง" — ตรวจยืนยันตัวเลขทุกข้อกับโค้ดจริงก่อนเชื่อ (4,460 บรรทัด / god function 1176-4444 / พารามิเตอร์ 10 / addEventListener 26 / gemini_api_key ที่ 2783 / วงจรสองทิศยืนยันจาก import จริง) แล้วผู้ใช้สั่ง "เริ่ม Phase 0+1"
- **Phase 0 (pin):** เทสต์ครอบคลุม 8 ไฟล์ **164 เคสเขียวบน baseline** (translationOverlay + InspectorGuard + translationOverlayVertical + verticalTypography + textFitting + bubbleLayoutOptimizer + ovalTextFitting + readabilityGeometry) + madge baseline lib/ = **3 วงจร** (เป้าหมาย 1 + งานเก่าไม่เกี่ยว 2)
- **ตัว A (1386b08) Phase 1 ตามแผน:** ย้าย TranslatedBubble/OverlayTextStyle/OverlayAdjustment/BubbleProportionalLayout ไป `lib/overlay/overlayTypes.ts` (leaf, import type ล้วน ไม่มี runtime edge) + re-export คืนจาก translationOverlay คุมผู้ใช้เดิม 135 ไฟล์; bubbleLayoutOptimizer ชี้ type ที่ overlayTypes — **ค้นพบแผนขัดตัวเอง:** Phase 1 แบบ type-ล้วนตัดวงจรไม่ได้ เพราะ bubbleLayoutOptimizer กิน fitTextForBubble/layoutBubbleAtFixedFont เป็น "ค่า" ด้วย (madge นับเฉพาะ value edge)
- **ตัว B (a895b5f) ดึงแกน fit ของ Phase 3 มาตัดวงจรให้จริง:** ย้าย wrapTextForBubble + layoutBubbleAtFixedFont + fitTextForBubble + BubbleTextFit + getSharedMeasureCtx (singleton canvas) ไป `lib/overlay/bubbleTextFit.ts`; bubbleLayoutOptimizer เปลี่ยนมา import จากที่นี่ = value edge ทิศกลับหาย (madge 3→2 ที่เหลือคือ cleaning + translation งานเก่า) ; translationOverlay re-export ทุกชื่อคืน และ measureBubbleRenderFit/growBubbleFrameToFit/fitTextInAdaptiveBubble/minimumBubbleWidthAtFixedFont อยู่ที่เดิม
- **พิสูจน์:** `npx tsc --noEmit` 0 error ทั้งสอง commit / eslint 0 error (เซต warning ของไฟล์ที่แตะ = baseline เป๊ะ 3 ตัว โดย fitTextForBubble ย้ายบ้านพร้อม warning ตัวเดิม) / เทสต์ครอบคลุม **164/164 รอบละครั้งหลังแต่ละ commit** / npm test เต็มรอบแรก 1 fail (flaky waitFor เดิมของ repo) รันซ้ำเต็มครั้งที่สอง **เขียวหมด** / pre-push guard ผ่าน 3 เกต (tsc + eslint + ruff)
- **บทเรียน:** (1) tsc TS18048 ที่โผล่ครั้งแรกคือ cascade ของ TS2307 (พาธ import ผิด → ฟังก์ชันกลาย any → narrowing พัง) แก้พาธแล้วหายทั้งชุด อย่าไล่แก้ narrowing ทีหลัง (2) แผนจาก AI ภายนอกเขียนเกณฑ์ Phase 1 ขัดกับหมวด 8 ของตัวเอง (วงจรจบที่ Phase 3) — ตัดสินใจยึดเจตนาแผน ดึงแกน fit มาทำตัว B เพื่อให้ประตู "madge แสดงวงจรหาย" เป็นจริง (3) แชตขนาน commit acac2a7 วางทับ a895b5f แล้ว push ก่อนผม (push ผมกลายเป็น Everything up-to-date) — ดวงดีที่งานไม่ชนกันเพราะ add เฉพาะไฟล์ตัวเองเสมอ
- **ค้าง/ต่อไป:** Phase 2 (แยก adjustment store ระวัง schema localStorage ห้ามเปลี่ยน) / Phase 3 ส่วนเหลือ (growBubbleFrameToFit ฯลฯ อยู่ translationOverlay ได้ตามดุล) / Phase 4 export / Phase 5 ผ่า paint เสี่ยงสูงสุดสุดท้าย / Phase 6 รัด type ลบ shim ใส่ madge ใน CI; แผนฉบับเต็มอยู่ C:\Users\PC\Downloads\refactor-plan.md (ยังไม่ได้ commit ลง repo)

## ตรวจรับ audit pstack 6 ข้อ + เติมคิวแปล extension (poteto-mode, receiving-code-review) — 2026-11-19

### Status: **push แล้ว CI เขียว** run 44563885276 บน `75d2fcb` (commits eafbc5e lint / 301fb8e คิวแปล / aa1930c งานค้างแชตขนาน / 75d2fcb แก้ await คิว) — verification pipeline ของ audit ผ่านครบ: tsc exit 0, vitest audit 15/15, ruff clean, pytest 334, npm test เต็ม 2390/2390

- **บริบท:** ผู้ใช้ส่งเอกสาร 2 ไฟล์ (docx = แผน WP-1.1→4.6 / PDF = audit P1-P6 พร้อมชุดแก้) สั่ง "ดูและไปทดสอบ" — ตรวจแบบ skeptical ต่อ audit จาก AI ตัวอื่น: ไล่ grep โค้ดจริงทีละ claim ก่อนเชื่อ
- **Verdict P1-P6 (ทุก fix ลงแล้วโดยแชตขนาน sprint 1-4: commits 264304b/fd08980/bfa11e6/2081cd1/77fdec7/9082eda):** (1) P1 sfx-policy conflict = หายแล้ว (client.ts null→safe ไม่ใช่ all-text, sfxPolicy รวมศูนย์ที่ lib/translation/sfxPolicy.ts; เหลือ side-channel localStorage อ่านใน client.ts เป็น nit ดีไซน์) (2) P2 ลบแคชถาวร = หายแล้ว (setSfxMode ใช้ applyLiveSfxPolicy non-destructive: hidden flag + cache sfxTranslated/sfxOriginal) (3) P3 ดัชนีเลื่อน = หายแล้ว (applyTranscriptUpdatesToBubbles อยู่ใน TranscriptModal ใช้ rawArrayIdx, controller import จากไฟล์เดียวกัน) (4) P4 modulo-8 + toDataURL = หายแล้ว (computeModuloAlignedCrop ใน DirtyRectInpainter.ts + MaskEditor ใช้ toBlob) (5) P5 = **ครึ่งเดียว**: ref-counted origin rule (activeOriginRules) ลงแล้วแต่ **คิวจำกัด concurrency ไม่มี** (6) P6 = หายแล้วทั้งสาม (flat.py LAB เฉพาะ crop / registerTextlessCleanResult แปลง detected_boxes→regions / ZIP ใช้ STORE ทุกจุด)
- **ของที่เพิ่มรอบนี้:** (1) คิวแปล extension ที่ขาด (301fb8e: enqueueTranslation + pumpTranslationQueue จำกัด 2 jobs, entry 4 จุดคือ context menu/click/message 2 แบบ; รอบแรกเทสต์ extension ล้ม 10+2 เพราะ enqueue ไม่คืน promise ให้ caller await — แก้ด้วย per-job `done` promise resolve หลัง flow จบ, บทเรียน: เปลี่ยน async dispatch ต้องรันเทสต์ extension ด้วย ไม่ใช่แค่ 3 ไฟล์ audit) (2) แก้ ruff lints เก่า 5 จุด (E501 pipeline.py:610 / F841 job1_id / I001 2 ไฟล์) ให้ `ruff check .` clean ตามเกตข้อ 3 ของ audit
- **เหตุการณ์ CI แดง 2 รอบ (จดไว้กันซ้ำ):** รอบ 1 = commit lint ของฉันกวาดงานค้างของแชตขนานใน pipeline.py (+169 NeuralCircuitBreaker/StageTimeouts) ขึ้นไปโดย schemas.py ยังไม่ commit → ImportError 11 ไฟล์ แก้ด้วย commit ส่วนที่เหลือทั้งก้อน (aa1930c, state ที่เทสต์ผ่านอยู่แล้ว) รอบ 2 = เทสต์ extension ล้มเพราะคิว (แก้แล้ว) — **บทเรียน: ก่อน push ต้องรัน `npm test` เต็ม + ตรวจ dirty tree ของแชตขนานก่อน add เฉพาะบางไฟล์**
- **ยืนยันสุดท้าย:** `npx tsc --noEmit` exit 0 / `vitest run` audit 3 ไฟล์ 15 ผ่าน / `ruff check .` clean / pytest เต็ม **334 ผ่าน** / `npm test` เต็ม **2390 ผ่าน** (1 fail แรก = flaky รันซ้ำหาย) / CI success
- **ค้าง/เปิด:** (1) side-channel localStorage ใน client.ts = nit ดีไซน์ตาม audit ยังไม่รีแฟกเตอร์ (2) เอกสาร audit/docx เก็บสำเนาไว้ scratch/audit-review/ (3) dirty tree ของแชตอื่น (.agents/AGENTS.md + docs) ยังค้างตามเจ้าของ ไม่แตะ

## สรุปเนื้อเรื่อง NTR Knightess ทั้งเกมพร้อม CG ทั้ง 96 ฉากเป็น HTML เดียว (poteto-mode, extraction+delegate) — 2026-11-18

### Status: **เสร็จแล้ว** ไฟล์ที่ emiyasanz/สรุปเนื้อเรื่อง_CG/เนื้อเรื่องและCG.html (6.8MB, ฝังภาพ base64 95 ภาพ, เปิดในเบราว์เซอร์ออฟไลน์)

- **ข้อมูลดิบ:** ถอดบทสนทนา 16,286 บรรทัดจาก 45 แผนที่ (script extract-story.js → dump/mapXXX.txt รวม 1.3MB) + ภาพในเกมเป็น PNG ธรรมดา (hasEncryptedImages:false) CG แกลเลอรี 95 ภาพ 640x360 รวม 5MB คัดลอกเปลี่ยนชื่อ cg01-95 พร้อม _mapping.json กลับชื่อเดิม
- **โครงเรื่องที่สรุปได้:** อาเทล (แอเทล พาร์รอต) อัศวินหญิงติดลายสักราคะ กลับมาเป็นครูสอนดาบ โคริอุส = ตัวละครผู้เล่น (เพื่อนสมัยเด็ก/คนรัก) เลือกได้ทุกฉากว่ามอง/ขวาง/เปลี่ยนเหตุการณ์ ผู้ชาย 4 คน = เกียร์ ล็อค ดอน เฮนจิ + เทอา (หลานอธิการบดี) + เนโมฟิลา (ครูห้องพยาบาล) เส้น if หลายสาย (โรงแรม/เมด/รางวัลนักเรียน/สะกดจิต) จบดี 3 แบบ + NTR 5 จบรายคู่ (จาก summary-C)
- **กระบวนการ:** poteto-agent 3 ตัวอ่าน dump แบ่งช่วง 1-19/20-39/40-49 เขียน summary-A/B/C.md (~70KB รวม, อ้างอิง map+event ทุกจุด) — agent รอบแรกตัวหนึ่งโดน user concurrency limit ต้องยิงซ้ำหลังตัวอื่นจบ; ชื่อตัวละครสะกดไม่คงที่ในบทแปล ให้ agent จดหลายสะกดไว้
- **ประกอบเอกสาร:** build-html.js md-to-html แบบมินิมอล + ฝังภาพ base64 จัดหมวด CG ตามตัวละคร (เกียร์/ล็อค/ดอน/เทอา/เฮนจิ 15, ตัวเอก 14, เนโมฟิลา 6, อาเทล 1) ตรวจ embedded 95 = ตรง 95 ภาพ, รอบแรก 13MB เพราะภาพซ้ำใน scenes.json แก้ด้วย dedupe เหลือ 6.8MB
- **เหลือไว้:** โฟลเดอร์ cg/ มี PNG แยกไว้ให้ด้วย; dump + summary อยู่ Temp/ntr-fix/story ถ้าจะทำฉบับปรับปรุง


---

## แก้เกม NTR Knightess (RJ01095162) โหลดเซฟแล้วเข้าฉากเองเดินไม่ได้ (poteto-mode, Bug fix) — 2026-11-18

### Status: **แก้เสร็จ + verify บนเกมวิ่งจริงแล้ว** (ไม่ใช่ repo ไม่มี commit) — ผู้ใช้เปิดเกมใหม่ Continue ได้เลย

### รอบ 2: กดดูฉากในแกลเลอรีแล้ว CG ไม่เล่น (ผู้ใช้รายงาน 2026-11-18) — แก้และ verify แล้ว

### รอบ 3: ใส่อนิเมชั่น + บทสนทนาแปลไทยเต็มลงเอกสาร (ผู้ใช้ขอ 2026-11-18) — เสร็จ

- **อนิเมชั่น = เฟรมลำดับ PNG ในเกม:** 472 กลุ่ม 18,829 เฟรม 2.1GB ที่ 1280x720 (เกมใช้ปลั๊กอิน PictureAnimation เล่นเป็นลูปฉาก H) — เข้ารหัสเป็น MP4 H.264 10fps ด้วย ffmpeg 8.1.1 (winget) แบบขนาน 4 งาน → 472/472 สำเร็จ 0 ล้มเหลว รวม 157.5MB ใช้เวลา 1.7 นาที (โฟลเดอร์ anim/anim001-472.mp4 + _mapping.json)
- **บทสนทนาแปลไทยเต็ม:** เพิ่มหมวดในเอกสาร กาง/พับได้รายแผนที่ 45 แผนที่ (จาก dump เดิม)
- **HTML ใหม่ 8.2MB:** 95 CG ฝัง base64 + 472 <video> อ้าง path สัมพัทธ์ anim/ (จัดหมวดตามตัวละครจาก prefix ญี่ปุ่น: เกียร์ 82, เทอา 74, ตัวเอก 68, ล็อค/ดอน 64, เฮนจิ 61, เนโมฟิลา/อาเทล 21, อื่น ๆ 17) — ตรวจครบ: video 472 = ไฟล์จริง 472, ไม่มี orphan; ข้อจำกัด: เอกสารต้องอยู่คู่โฟลเดอร์ anim/ (CG ฝังในตัวไม่ต้อง)
- **บทเรียน:** ffmpeg ต้องระบุ -start_number ต่อกลุ่ม (เฟรมเริ่มเลขไม่ตรงกัน); patch ไฟล์ JS ด้วย replace ที่มี 
 ใน string = เขียนข้ามบรรทัดจริงจน SyntaxError — เขียนไฟล์ใหม่ทั้งไฟล์ปลอดภัยกว่า (เจอซ้ำจาก bash inline ด้วย)


- **Root cause 2 ชั้น (ทั้งคู่พิสูจน์ด้วย CDP กดปุ่มจริง):** (1) performTransfer ของ MV ถูกเรียกจากจุดเดียว (Scene_Map.onMapLoaded, rpg_scenes.js:569) แต่ playSceneDirect แค่ reserveTransfer ไม่เรียก SceneManager.goto(Scene_Map) → transferring:true ค้างตลอด 12s แผนที่ไม่ย้าย = ไม่มี CG (2) เซฟผู้ใช้จอดกลาง event router ของเกม (Map002 ev30 = autorun 8 หน้า ไม่มีเงื่อนไข ทำหน้าที่ย้ายผู้เล่นออกจากแผนที่เสมอ) มันเลยแย่งคิว transfer (ทับพิกัดของมอด) → ตัวละครเดินเอง = อาการที่ผู้ใช้เห็น
- **แก้ cheat_mod.js:** เพิ่ม SceneManager.goto(Scene_Map) หลัง reserveTransfer ทั้ง 4 จุด (playSceneDirect / ปุ่มวาร์ปห้อง / ปุ่มกลับจุดเดิม / ปุ่มวาร์ปหาในการ์ด) + เพิ่ม abortRunningEvent() (terminate+clear interpreter ใหญ่, เคลียร์ starting flags, message.clear, เคลียร์ reserved common event) เรียกก่อนวาร์ปทุกจุด
- **ผล verify (กดปุ่มจริง):** กดการ์ดดูฉาก → interpreter เดิมโดน abort (interpEv 30→0) → ย้ายเข้า Map 49 ตรงหน้าการ์ดพอดี → event ฉาก ev18 เริ่มเอง pictures:1 + message รอกด = CG เล่นจริง; node --check ผ่าน; backup cheat_mod.js เดิมยังอยู่ใน backup_before_fix_2026-11-18
- **หมายเหตุสำหรับผู้ใช้:** เซฟช่อง 20 จอดกลางคัตซีนจัดเส้นทางของเกม (router พาเข้าห้องแกลเลอรีเอง) ทุกครั้งที่โหลดจะเห็นตัวเดิน/วาร์ปช่วงแรก = พฤติกรรมเกม ไม่ใช่บั๊ก; ต้องปิดเกมเปิดใหม่เพื่อโหลด JS ที่แก้


- **อาการ:** ปลดฉาก CG ด้วย cheat_mod.js แล้วโหลดเซฟเดินไม่ได้ (คลิก/ลูกศรไม่ทำงาน) เกมเข้าฉากเอง
- **Root cause (พิสูจน์ด้วย runtime ผ่าน CDP):** unlockAllCGs() เปิดสวิตช์ extra 26 ตัว โดย **2011/2022/2032/2044/2054/2062 เป็น gate ของ common event parallel END分岐** (ฉากจบ 6 ตัวละคร ce561/582/601/624/643/654 — ในตัวมี MoveRoute/ShowPicture/CallCommonEvent ครบ) สวิตช์ค้าง ON → ฉากจบวิ่งเองตลอด → ห่วงโซ่ย้ายฉากอัตโนมัติ 49→6(ฉากนอน autorun ev1 มีตัวเลือกข้าม)→7(บ้าน) → eventRunning ค้าง true → canMove() false ตลอด หลักฐานเทียบเซฟก่อนมีมอด (April 2026, 37 สวิตช์, ไม่มี 1661-1786) vs ปัจจุบัน (250)
- **ข้อจำกัดที่เจอระหว่างทาง:** (1) เซฟเกมนี้ใช้ JsonEx ดัดแปลงเก็บ array เป็น {"@c":len,"@a":[...]} อ่านตรง ๆ ได้ค่าหลอก (สวิตช์ 0 ตัว) ต้องถอดก่อน (2) เกมมี autosave กลาง event (ce11 → SaveCommand save 20) เซฟมี interpreter ค้างเป็นเรื่องปกติ จบเอง 2 เฟรม ห้ามไปงมแก้ (3) NW.js ตัวนี้กิน flag CDP ทั้ง CLI และ chromium-args → รัน www/index.html ใน Chrome (--allow-file-access-from-files + ฉีดเซฟ localStorage คีย์ RPG FileN/RPG Global/RPG Common/RPG AnotherNewGame Mk2) คุมด้วย CDP แทน (4) Chrome window โดน occlude = frameCount หยุด วัดอะไรก็หลอก ต้องเติม --disable-backgrounding-occluded-windows --disable-background-timer-throttling (5) listWindow.select(N) → savefileId = index+1 (clamped)
- **แก้ 3 จุด:** (1) www/js/cheat_mod.js — ลบ extra ออกจาก unlockAllCGs เหลือเฉพาะ 1661-1786 (ช่วง shared switches ที่ UTA_CommonSave ประกาศเอง) (2) ผ่าตัดเซฟ: decode LZ → ปิดสวิตช์ 2011/2022/2032/2044/2054/2062 + 1680/1700/1720/1740/1760/1780 → compressToBase64 เขียนกลับ ตรวจย้อนด้วย decode ใหม่ ครบ file1/file10/file20 + .bak ทั้ง 2 (3) คืนตำแหน่งเล่นจริง: file20=Map 2 (13,10), file1=Map 7 (43,20) ตามก่อนเข้าห้องแกลเลอรี
- **ผล verify (เกมวิ่งจริงใน Chrome):** โหลดช่อง 20 → canMove:true eventRunning:false, เดินจริง [3,4]→[3,5]→[4,5], เฝ้าดู 30 วิ ไม่มีฉากวิ่งเอง, สวิตช์แกลเลอรียังเปิด (126 ก่อนคืนตำแหน่ง / 120 หลังคืน เพราะ 6 ตัวเป็น story marker ที่เกมเขียนเอง — scan ยืนยันไม่มีใครอ่าน)
- **Backup:** emiyasanz/backup_before_fix_2026-11-18/ (cheat_mod.js เดิม + เซฟทุกไฟล์ก่อนแก้ + gallery_position_file1/20) และ backup_before_cg_unlock เดิมยังอยู่
- **ค้าง/เปิด:** สวิตช์มอดยุคเก่าค้างในเซฟ (574, 981-990, 1637, 1642, 180) สแกนแล้วไม่มีใครอ่าน = ฝุ่น ปล่อยไว้; .rpgsave ระดับ root (นอก www/save) เป็นของตาย เกมอ่านเฉพาะ www/save (ยืนยันจาก StorageManager.localFileDirectoryPath)



---

## เปิดสาย paddle evidence แบบ surgical (poteto-mode, playbook Bug fix ต่อ 2) — 2026-11-18

### Status: **push แล้ว** (commits d977b80 เทสต์ล้มก่อน / 926f821 fix) — pytest **319 ผ่าน** (เพิ่ม 2 เทสต์) — matrix 12 หน้า paddle-on vs paddle-off: **+5 clean ใหม่ล้วน, 0 regression, 0 SFX flip** — live ยืนยัน: หน้า A 5 region ที่ผู้ใช้ repair เองยัง clean ครบ, หน้าร้องเรียน 9 clean ไม่แปรปรวน — paddle มีชีวิตบน service แล้ว (detect 2.0-2.7s/หน้า CPU)

- **ต่อจาก entry ด้านล่าง (balloon rescue):** ผู้ใช้เลือก "ทดลองติดตั้ง paddle" จาก 4 ทางเลือก (AskUserQuestion) — วัดก่อนเสนอ: CTD prob ใน rect ก้อน SFX ถูก mask ครอบหมด (uncovered=0) จึงตัดทาง "ลด threshold" ทิ้ง; mask ในก้อน = blob ยักษ์ 2 ก้อนไม่ใช่ glyph ขัง → ทาง split-region ก็อ่อน
- **การติดตั้ง (บทเรียนสำคัญ):** `pip install paddleocr` พยายาม **แทนที่ numpy (2.5.1→1.26.4) + cv2** ของ venv production (paddleocr 2.8.1 pin numpy<1.27 + opencv-contrib) — รอบแรกโดน cv2.pyd lock ของ service ช่วยไว้ แต่ numpy โดนลดรุ่นค้าง (pytest 317 ยังผ่านใต้ 1.26.4); ต้องติดตั้งแบบ `--no-deps` แล้วเติม deps เอง: ลำดับจบสาย = **paddlepaddle 2.6.2** (3.3.1 = OneDNN `fused_conv2d` error คู่กับ paddleocr 2.8 บน Windows) + paddleocr 2.8.1 + shapely/pyclipper/scikit-image/imageio/imgaug/decorator/astor + **protobuf 3.20.3** (7.35 ชนกับ proto ของ paddle 2.6); smoke test อ่าน "HELLO WORLD" conf 0.99
- **ผลวัด paddle ตามที่เขียนเดิม (invasive):** block 23→96/หน้า (ยิงทุก line box เป็น block ไม่มีเงื่อนไข) → region เดิมรวมใหม่ทั้งหน้า → **+10 clean แลก −4 regression** รวม region ที่ผู้ใช้ repair เอง (714,164) กลับไป review — ไม่รับ
- **แก้ surgical (detector.py, delegate poteto-agent):** paddle box ที่ทับ CTD evidence ≥50% ของพื้นที่ box = **corroborate อย่างเดียว** (upgrade source=BOTH + conf) ไม่ stamp prob ไม่เพิ่ม block/region; box ในพื้นที่ที่ CTD มองไม่เห็น = พฤติกรรมเดิม (stamp + region + block); ลบ `matched` dead flag; เทสต์ failing-first pin 2 พฤติกรรม (covered=ไม่ stamp/เพิ่ม block, uncovered=ได้ evidence) — ทำได้ปลอดภัยเพราะ paddle เพิ่งมีชีวิต ไม่มีพฤติกรรมเดิมให้พัง
- **ผลวัดหลัง patch (12 หน้า, fixballoon→paddleon):** region เดิมนิ่งทุกหน้า (หน้า A 12→12, p2 18→18, p1 13→13) + **region ใหม่ล้วน +5** (p30 +3 dialogue/narration, p20 +1 narration, 00f68243 +1 narration) ไม่มีแถว sfx ใน diff เลย
- **สภาพ venv ปัจจุบัน (ต่างจากก่อนทดลอง):** numpy 1.26.4 (pytest 319 ผ่าน), protobuf 3.20.3, +8 แพ็กเกจ paddle ชุด; ไม่ได้ประกาศใน pyproject (fresh venv/CI = paddle-off แบบ graceful ผ่าน try/except เดิม) — ถ้าจะทำให้ทุกเครื่องมี paddle ต้องเขียน install doc/extra แยก (รอเกต)
- **ค้าง/เปิด:** (1) หน้าร้องเรียน "THEN..." ยังไม่ถูกแยก (paddle-on แบบ surgical: 00c3bd01 9→9 ไม่ขยับ) — คลาสนี้เหลือทางวิเคราะห์เชิงลึกต่อ เช่น ยิง paddle เฉพาะ crop ของก้อน preserve (คล้ายผล crop-test ที่เจอบับเบิลเมื่อ crop เดี่ยว) (2) venv ต่างจาก fresh-install: จดไว้แล้ว อย่าลืมตอนย้ายเครื่อง (3) region-hints ให้ Gemini ยังรอเกต

## ต่องาน "ตรวจไม่หมด + รอยจุดๆๆๆ": balloon rescue ผ่านเกณฑ์ interior วัดจริง (poteto-mode, playbook Bug fix ต่อ) — 2026-11-17

### Status: **push แล้ว** `4b7a305..ac14c89` (3 commits: d834a97 เทสต์ล้มก่อน / c976fba fix / ac14c89 docs) — CI run 44129693561 **success** — pytest **317 ผ่าน** (เพิ่ม 4 เทสต์ failing-first) — matrix 12 หน้า before/after: **+18 clean, 0 SFX flip, 0 region lost** — พิสูจน์ live แล้ว: บับเบิลผู้ใช้ (712,1130) = dialogue/clean 0.93 (เดิม preserve), หน้า A 5 region ที่ผู้ใช้ต้องกด repair เอง = clean อัตโนมัติครบ 5/5, crop ผู้ใช้ = clean — ผู้ใช้สั่ง "ห้ามดูภาพเดิม" = งานรอบนี้วัดด้วยตัวเลข/OCR-cache ล้วนไม่เปิดภาพเลย

- **ต่อจากแชต `2b8116b8` ที่ถูกตัดกลางคัน 17 พ.ย.:** ผู้ใช้รายงาน "ตรวจไม่หมด + จุดๆๆๆ" — วิเคราะห์จาก 111 jobs ใน cache คืนนั้น: rect คงที่ทุก run แต่ clean พลิก = มาจากปุ่ม repair/restore ของผู้ใช้ (`pipeline.py` retry path stamp conf 0.95) ไม่ใช่ nondeterminism; **เศษ dark ที่เหลือหลังล้าง = ศิลป์นอก mask ทั้งหมด** (NEW_dark≈0 ทุก region ทั้ง 2 หน้า) = "จุดๆๆๆ" คือข้อความเล็กที่ preserve ค้าง ไม่ใช่ความเสียหายจาก cleaner
- **Root cause (วัดระดับ contour):** บับเบิลจริง 2 คลาสโดน rescue path เดิมตัด — (1) `minimum_area=rect×1.10` ตัดบับเบิลกลม (พื้นที่วงรี = 0.785×rect; บับเบิลผู้ใช้วัดได้ 0.92-1.02×rect) (2) กฎ "แตะขอบหน้าต่าง = ไม่นับ" ตัดบับเบิลเปิดบนพื้นขาว (4 region จริง cover 0.85-1.00 แต่โดน guard ตัวเดียว)
- **ตัวแยกที่วัดได้จาก 11 หน้า:** interior uniformity ของบับเบิลจริง ≥0.85, ของ SFX ทุกตัว ≤0.79 (gap 0.07) + irreg ceiling 0.42 เดิมกัน fixture เส้นพู่กัน/แว่น/ゴゴゴ (irreg 0.59-1.00)
- **แก้ (`text_eligibility.py` +44):** relaxed pass ต่อท้าย strict pass ใน `_closed_light_backing_features` — sweep T∈{200,215,220}, เลือก contour แนบ text ที่สุด, อนุญาตแตะขอบ, gate: cover≥0.85 / interior≥400px / uniformity≥0.85 / light≥0.70 / irreg≤BUBBLE_REGULARITY_CEILING — strict pass เดิม byte-identical, เพิ่ม pre-filter contour เล็กกว่า 0.85×mask (perf)
- **เทสต์เดิม 1 ตัว flip ตามนโยบายใหม่:** `test_open_white_area_...` (68a50a4) เดิมกัน open-white ไม่ให้ได้ evidence — ตอนนี้ typeset บนขาว = กู้ได้ตามการวัด, SFX ยังถูกกันด้วย gate ใหม่ (ยืนยันจาก matrix)
- **ผล matrix (12 หน้า: 6 corpus 638800 + หน้าร้องเรียน + หน้า A + 3 หน้า cache อื่น):** preserve→clean 18 จุด (ทุกจุด interior-u ≥0.85, irreg ≤0.43), บทบาท narration↔dialogue พลิกบางส่วน (ป้ายอย่างเดียว action ยัง clean), SFX ทุกก้อนรวม region-8 หน้า A (u0.78/irreg1.00) ยัง preserve
- **ข้อจำกัดที่จดไว้:** (1) ข้อความที่ detector จับไม่ได้เลย (เช่น "THEN..." ใน rect ของก้อน SFX บนหน้าร้องเรียน — CTD ไม่เห็น, paddle branch ตายเพราะ `paddleocr` ไม่ได้ติดตั้งใน venv และ api.py กลืน ImportError เงียบ ๆ) = อีกคลาส ยังไม่แก้ รอเกต (ติดตั้ง paddleocr เสี่ยง numpy 2.x compat หรือทำ bubble-driven secondary detection) (2) probe vs live ต่าง segmentation เล็กน้อยบน 1 region (refine หลัง protection) — ไม่กระทบเป้าหมาย (3) script before/after รอบแรกโดน zombie shell จาก TaskStop ขโมย stash → 5 หน้าท้าย rerun แยกแล้ว (TaskStop บน Git Bash ไม่ฆ่า process tree จริง)
- **สคริปต์หลักฐาน:** scratch/detect-recall/ (`_dot_probe2.py` เศษ dark, `_balloon_why.py` per-contour เหตุผล, `_rescue_sweep.py` กฎ 3 แบบ 11 หน้า, `out-baseballoon-*/out-fixballoon-*` matrix, `live-after-*.json` ผล live)

## แอปแปลซับวิดีโอ: UI ครึ่งจอ immersive + slim bar เสร็จ → checkpoint commit + push (poteto-mode, video-translator-app) — 2026-11-15

### Status: **push แล้ว** `9ab769b..9ee9ec5` (commit `9ee9ec5` 13 ไฟล์ +675/−97) — gate เขียว 2 รอบ (pre-commit + pre-push hook: tsc/eslint/vitest 25 ไฟล์ 79 เทสต์) + `npm run build` เขียว — ผู้ใช้ยืนยันทดสอบครบ ("ครบหมดแล้วนะ") ก่อน commit

- **ของที่ลง commit (งาน UI ของ session นี้):** (1) หน้าแก้ซับแบบครึ่งจอ immersive — VideoPlayer `fill` prop (วิดีโอกลายเป็นพื้นหลังเวที), vignette + banners + chunk strip ลอยเฉพาะจอใหญ่ `xl:`, rail กระจกขวา 340px (Timeline + SubtitleEditor), จอเล็กเรียง flow ปกติไม่ทับวิดีโอ (แก้ตามรายงานผู้ใช้ "ซ้อนกัน") (2) slim control bar ใต้ซับตาม crop ที่ผู้ใช้ส่ง — play/pause, เวลา fmtClock, seek track ลากด้วย pointer capture, ปุ่มเสียง, ซับยกขึ้น +50px, ซ่อน native controls ใน fill mode (3) Timeline ย้ายจาก capsule ลอยเข้าไปไว้บนสุดของ rail ทุก viewport
- **งานคู่ขนานที่ถูก fold เข้า commit เดียวกัน:** hardsub 4 ชุดที่ค้าง not committed ใน working tree เดียวกัน — NVENC auto-probe + `FFMPEG_VIDEO_ENCODER` env, anamorphic SAR normalize (`scale,setsar=1` ก่อน `ass`), CQ 30 VBR ลดขนาดไฟล์, portrait stretch fix (`probeVideoDimensions`) — เกตครอบรวมทั้งหมด 79/79 ก่อน push, `.env.local` gitignored จึงอยู่ในเครื่องเท่านั้น
- **ตรวจหน้าแอปจริงก่อน commit:** screenshot 1440×900 + 390×844 ด้วย demo video ฉีดเข้า IndexedDB + 6 fake cues — slim bar อยู่ใต้ซับตรง crop, rail/kare ไม่ทับวิดีโอทั้งสอง viewport (รายละเอียดใน docs/AI-WORKING-NOTES.md ของ video-translator-app)
- **ค้าง/เปิด:** `scratch/` โปรโตไทป์ UI (variant a-d) ยัง untracked รอผู้ใช้เลือกเก็บหรือทิ้ง; deferred เดิม — truncation flag response plumbing, OCR toggle เป็นตัวเลือก repair pass, ฟอนต์ hardsub เพิ่มชุด, `hasLanguageLeakage` ติด false positive บน cue ไทยล้วน, toolbar แก้ซับตัดบรรทัดแนวตั้งใน rail 340px

## จัดคิวเหลือของงานเคลียร์ C:: ย้าย Roblox ปิดจ็อบค้าง (poteto-mode, disk cleanup ต่อเนื่อง) — 2026-11-15

### Status: **Roblox ย้ายเสร็จ** — C: เหลือว่าง 54.73GB (จาก 16GB ตอนเริ่มเซสชันนี้ = คืนไปรวม ~38GB) — ไม่มี commit (งานจัดไฟล์เครื่อง ไม่ใช่โค้ด repo)

- **Roblox 5.8GB ย้ายด้วย junction ตามแบบ hermes:** เช็กก่อนว่า `RobloxPlayerBeta` ปิดแล้ว (tasklist ไม่เจอ roblox/prism/minecraft) → `robocopy /E /MOVE /MT:8` จาก `AppData\Local\Roblox` ไป `F:\MovedFromC\Roblox` → สร้าง junction คืนที่เดิม — นับไฟล์ 3 จุดตรงกัน 61,635 = 61,635 = 61,635 (script `move-roblox.ps1` ใน Temp มี guard ป้องกัน dst ซ้ำ + ไม่ลบ src ถ้ายังมีของเหลือ)
- **ของค้างที่ตรวจแล้วจบไปเอง:** orphaned Prism installed copy บน C: **ไม่มีแล้ว** (ไม่มี `Program Files/PrismLauncher`, `%APPDATA%\PrismLauncher`, `%LOCALAPPDATA%\PrismLauncher` — ตรวจ du ทั้ง 4 path) และ Start Menu shortcut `Prism Launcher.lnk` ถูกชี้มาที่ `F:\Prism Minecraft\PrismLauncher\prismlauncher.exe` ถูกต้อง (อ่าน target จาก .lnk ด้วย WScript.Shell) = ใครบางคน (ผู้ใช้หรือเซสชันขนาน) เคลียร์ไปแล้ว ลบข้อค้างทิ้งได้
- **เหลือเป็นทางเลือกให้ผู้ใช้ (ยังไม่ทำ):** (1) SD `Android` 21.5GB app data บนมือถือ = เกมเซฟของแอป ย้ายไม่ได้ไม่ปลอดภัย แนะ backup ด้วย adb ถ้าอยากเก็บ (2) `C:\Users\PC\Downloads` ยังไม่ได้จัด (du นับไม่จบภายใน 120s = ไฟล์เยอะ ยังไม่รู้ขนาดจริง) (3) Temp มีสคริปต์ทำงาน 15 ไฟล์ (เล็ก เก็บไว้เป็นหลักฐานได้)
- **Recycle bin บน C: ว่างเกือบสนิท** (du อ่านได้ 1KB — ตัวสำเนาที่ลบใน dup cleanup ใช้ trash ที่ E: แยกต่างหาก ไม่ได้ทิ้ง bin)
- **บทเรียน:** `du -sh` บน Git Bash กับโฟลเดอร์ไฟล์เยอะ (Roblox 61k files, Downloads) ลากเกิน 120s timeout และตอน background kill แล้ว stdout ว่าง (du -s พิมพ์ตอนจบเท่านั้น) — ใช้ robocopy /L วัดแทนตาม memory เดิม

---

## ตรวจธีม Ventoy Acheron v2 บนแฟลชไดรฟ์ (poteto-mode, Investigation ตรวจของจริง) — 2026-11-15

### Status: **ธีมถูกต้องพร้อมใช้** — ตรวจของจริงบน H: ทุกจุดผ่าน (งานนี้ทำโดยแชต Gemini/antigravity มาก่อน ผมมาตรวจยืนยัน) — ยังไม่ได้รีบูตพิสูจน์บนเครื่องจริง (ผู้ใช้ทดสอบเอง)

- **ผลตรวจผ่าน (หลักฐานวัดจริง):** (1) ไฟล์ครบ 21 ชิ้นที่ `H:\ventoy\theme\Acheron\` (H: = partition Ventoy exFAT 57.7GB, I: = VTOYEFI) (2) `H:\ventoy\ventoy.json` JSON valid, theme.file ชี้ `/ventoy/theme/Acheron/theme.txt`, gfxmode 1920x1080, display_mode GUI (3) background.png = 1920x1080 ตรง gfxmode, ดูภาพจริงแล้วเส้นเรียบไม่มีรอยหยัก (4) กล่องกระจกฝังจริง: สแกนขอบแดงเจอ x 130-680, y 450-940; กล่องเมนู theme.txt (145,496 + 520x410 → ถึง 665,906) อยู่ในกล่องนี้พอดีมีระยะเผื่อขอบ (5) `item_*.png` 9-patch ครบ 9 ชิ้น พิกเซลจริง = ดำโปร่ง RGBA(24,20,30,alpha 200) + ขอบแดงเข้ม (120,35,55,230) = ทุกรายการมีแถบพื้นหลังจริง (6) `select_*.png` = แดงสด RGBA(187,11,48,255) ขอบขาว (7) แหล่ง 4K มีจริง: `acheron eidelon image2.webp` วัดจาก header = 4096x2048 (8) SHA256 ไฟล์บน H: ตรงกับ `F:\Downloads_Archive\Tools\Ventoy_Acheron_Theme` ทั้ง 21 ไฟล์ + zip 2.15MB อยู่ (9) เอกสาร `acheron_ventoy_theme.md` อยู่ที่ `C:\Users\PC\.gemini\antigravity\brain\38931bb7-…\`, ภาพจำลองในนั้นตรงกับของจริง
- **ข้อสังเกต (ไม่ต้องแก้):** (1) `H:\ventoy\theme\Acheron\ventoy.json` เป็นไฟล์ซ้ำของตัวบน `/ventoy/` — Ventoy อ่านเฉพาะตัวบน ตัวในธีมเฉย ๆ (2) boot_menu สูง 410px รับ ~9 แถว (item 36+spacing 6) แต่รากมี ISO ~11 ไฟล์ → เกินจะมี scroll ในเมนู ใช้ได้แต่ต้องเลื่อน (3) timeout label top=905 ทับขอบล่าง boot_menu (906) 1px มองไม่เห็น (4) โฟลเดอร์ icons ใน backup ไม่ถูกอ้างใน theme.txt (5) ข้อความรายงานเดิมว่า "ภาพ WebP เดิม 1024x512" ไม่ตรงไฟล์ที่เหลือ (image.webp = 2048x1024) — จำผิดเล็กน้อย ไม่กระทบผล
- **บทเรียน:** PowerShell inline ผ่าน Git Bash โดน bash ขยาย `$` พังซ้ำอีก — เขียนเป็นไฟล์ .ps1 แล้วรันด้วย `-File` เท่านั้น (ยืนยันกฎเดิมใน memory); PowerShell 5.1 System.Drawing ไม่อ่าน WebP — อ่านขนาดจาก RIFF/VP8 header ด้วย node script แทน; สคริปต์ตรวจทั้งหมดอยู่ `C:\Users\PC\Downloads\_ventoy_check\` (check_theme.ps1, dump_pixels.ps1, scan_panel.ps1, compare_backup.ps1, webp_dims.js)

## ไล่คิวงานค้าง: การ์ดดำ + ขอบ irreg + สรุปโฟลว์ Gemini (poteto-mode, playbook Bug fix ต่อ) — 2026-11-15

### Status: push แล้ว `18dd0be` — pytest 313 ผ่าน (เพิ่ม 3 เทสต์) — **พิสูจน์ live: การ์ดดำ p1 ทั้ง 3 ใบ = repaired/clean conf 0.900** (ก่อนหน้านี้ preserve ทั้งหมด) — คิวข้อย่อยที่เหลือจากรายการ "ที่ยังไม่ครบ" จบตามรายการด้านล่าง

- **บับเบิลพื้นมืด/การ์ดดำ (วัดก่อนเขียนโค้ด):** โค้ดปัจจุบันล้างได้แล้ว 2/3 ใบผ่าน enclosure branch (e=0.90) — ใบที่พลาด (p1 region-15) ไม่ได้เพราะขาด feature แต่เพราะเส้นศิลป์บาง ๆ ที่แตะการ์ด ทำ dark mask รวมกันเป็น blob เต็มหน้าต่าง → โดนเกณฑ์ touches_edges ตัด (ยืนยันด้วย enclosure_diag.py ทีละ gate); เพื่อนบ้านที่ได้เพราะ blob บังเอิญไม่แตะขอบ = หลักฐานเปราะ ไม่ใช่ดีไซน์
- **แก้ `_backing_shape_scores`:** raw pass ไม่เจอ → retry บน opened dark mask (MORPH_OPEN 3x3 ×2 ตัดเส้นบาง) **ด้วย minimum_area เดิม** — เวอร์ชันแรกลองลดเกณฑ์พื้นที่เป็น 0.30×rect แล้ววัดเจอ false positive 3 จุด (p30 เส้นพู่กัน, p12 กรอบแว่น, p12 ดำ ゴゴゴ — ดูภาพ crop ยืนยัน) จึงตัดกลับ: คอนทัวร์การ์ดจริงวัดได้ 33,376 ≥ เกณฑ์เดิม 31,103 อยู่แล้ว ส่วน slash/แว่น/ゴゴゴ = 0.3-0.7×rect ถูกกันเองตามธรรมชาติ
- **ขอบ irreg 0.35:** สแกน band [0.35-0.42] ทั้ง corpus (u≥0.55, light≥0.70, preserve) เจอ 2 region = ข้อความจริงทั้งคู่ (disclaimer แนวตั้ง irreg 0.405 + บับเบิล "Wait!" 0.351), ไม่มี SFX ใน band → เพิ่ม `BUBBLE_REGULARITY_CEILING = 0.42` ให้ bubble_like ใช้แทน SFX_FEATURE_THRESHOLD — fixture เดิมไม่ทับ (irreg 0.46 เหนือเพดาน, clothing ถูก light gate คุม)
- **ผล v4 matrix (เทียบสถานะที่ push แล้ว, จับคู่ rect-overlap):** +3 ตามเป้าหมายพอดี (การ์ดดำ p1 → dialogue 0.9, disclaimer p2 → narration 0.931, Wait! p20 → narration 0.95), 0 false positive, 0 lost, ไม่มี SFX flip — pytest 313 (เพิ่มเทสต์: boundary rescue / card recovery / slash rejection)
- **โฟลว์ review → Gemini (สรุปจากการอ่านโค้ด):** /api/translate รับภาพเดียว (imageBase64) — Gemini หาข้อความเองบนภาพนั้น ข้อมูล region/mask ของ ocr-service ไม่ถูกส่งไปด้วย (มีแต่ policy.sfx, glossary, pronounMatrix) → ข้อความบนงานศิลป์ (p20 แนวตั้ง) จะได้แปลก็ต่อเมื่อ Gemini box เอง; **ข้อเสนอขั้นถัดไป (ยังไม่ทำ รอเกตผู้ใช้):** ยิง rect ของ region ที่ preserve ไปใส่ prompt เป็น hint ("มีข้อความที่เราเก็บไว้ตรงนี้ ลอง detect ด้วย") — เปลี่ยนพฤติกรรม Gemini ทุกหน้า ต้อง validate แยก
- **scopedRecognitionImage:** ยืนยันด้วย grep ทั้ง repo + `git log -S` — **สัญลักษณ์ไม่มีอยู่จริงทั้ง working tree และ history** (โน้ตรอบก่อนเขียนชื่อไม่ตรง หรืออ้างของที่ไม่เคย commit) — ไม่มีอะไรต้องลบ ลบ item ทิ้ง
- **เก็บกวาด:** ลบ `scratch/detect-recall/app-prefix` + `probe_prefix.py` (โค้ด pre-fix copy หมดอายุ); เหลือ probe/matrix scripts + reports ล่าสุดไว้เป็นหลักฐาน
- **ค้าง/เปิด:** (1) ข้อเสนอ region-hints ให้ Gemini (ข้างบน) (2) บั๊กเก่า frontend: restore canvas ดำ + TDZ intermittent — แยก session (3) บับเบิลดำอื่น ๆ ที่ยัง preserve เพราะ blob ยังแตะขอบจริง ๆ (ไม่ใช่เส้นบาง) ยังไม่ครอบ

## ทำ fix ให้มีชีวิตบนแอปจริง + พบและแก้ mask-quality ของ hybrid detector (poteto-mode, playbook Bug fix ต่อ) — 2026-11-15

### Status: **push แล้ว** `a93e3ca..cf48fd9` (8 commits: 313c1f0+3d46fe2 เดิม + 3d24560 test / a530853 fix detector / 2c270ff regen policy / 67d7d4c+9849bd0 docs / cf48fd9 ruff sort) — CI run 43631706071 **success** — pytest 310 ผ่าน (เพิ่ม 1 เทสต์ failing-first) — **พิสูจน์บน live :8765 แล้ว: บับเบิลผู้ใช้ = repaired/clean conf 0.9116 (เดิม preserve 0.498)** + :3000 build ใหม่แล้ว (chrome fix มีชีวิต); ครั้งแรก push ถูก pre-push hook ตัน (ruff I001 sort import ในเทสต์ใหม่) แก้แล้วผ่าน

- **ต่อจาก entry ด้านล่าง (bubble rescue `313c1f0`):** งานแรก = restart uvicorn (`scratch/detect-recall/restart-ocr.ps1`) + rebuild :3000 (standalone) — แล้ว**ตรวจซ้ำบน live service ด้วย POST /v1/jobs จริง** พบว่าบับเบิลผู้ใช้**ยัง preserve (conf 0.498)** ทั้งที่ probe รอบก่อนบอกว่า rescue ได้
- **Root cause ชั้นสอง (พิสูจน์ด้วยการวัด):** production ใช้ `HybridTextDetector` (api.py `_default_pipeline_factory`) แต่ probe รอบก่อนวัดด้วย `TextDetector` (plain) — probe โหมด hybrid (`out-user-hybrid`) ตรงกับ live เป๊ะ (conf 0.498, rect เดียวกัน) = fix เดิมวัดผิด surface; บน hybrid mask ของบับเบิลอ้วนเป็น blob 18.3k px ครอบบับเบิล + คูศิลป์รอบขอบ (rect โต 91x177→101x196) — feature ทั้งหมดวัดจาก "backing ring นอก mask" (padding 18px) จึงเลื่อนไปอยู่บนศิลป์อึด → u 0.91→0.46, light 0.71→0.64 → guard ไม่ผ่าน และ feature ของบับเบิลผู้ใช้ทับซ้อนกับศิลป์จริง (p2r10 "Ain't no way" u=0.44/light=0.61) = การผ่อนเกณฑ์ eligibility แก้ไม่ได้ ต้องแก้ mask
- **ห่วงโซ่ mask อ้วน (วัดด้วย seed_diag/mask_diag/refine_stage_diag ใน scratch):** hybrid เขียนทับ CTD prob ด้วย strokes dilate ≤3px @0.95 (ทั้ง block loop + paddle branch) + saturated-fusion revert ใช้ seed หลวม @0.25 แล้ว dilate ต่อ → seed 13k ใน crop 18.9k → refiner hole-fill ยัดถึง 97% ของ crop กลืนขอบบับเบิล+ศิลป์; plain (raw prob, seed 6.5k) ได้ mask ทรงบับเบิล 13.5k
- **แก้ (detector.py):** (1) crop ที่ CTD seed หนาแน่น ≥10% → เขียน raw local_prob เท่านั้น ข้าม strokes (2) saturated-fusion (>40%) revert เขียน local_prob + glow โดยไม่ dilate (3) ทุก stamp ใหม่ผ่าน `_overlay_text_evidence` = เขียน 0.95 เฉพาะจุดที่ CTD หูหนวกจริง (<0.05) — soft-contrast text (0.05-0.35) ยังใช้ raw prob + adaptive cut ของ refiner — ผล: mask บน crop ผู้ใช้ = plain เป๊ะทุกพิกเซล (prob@0.5 = 5492, mask 13458)
- **ผลวัด matrix เต็ม (hybrid, ก่อน/หลัง จับคู่แบบ rect-overlap):** USERCROP +1 (บับเบิลผู้ใช้!), p1 +3−1, p2 +1−1, p20 +3−1, p5 +2−0, p12 +4−0, p30 +6−0 = **+20 clean ใหม่ที่มี feature บับเบิลครบ (u≥0.91), ไม่มี SFX flip**; lost 3 = (1) p2 ลายกากบาทบนศิลป์เคยถูกล้างผิด → ตอนนี้ preserve = ปลอดภัยขึ้น (2) p1 บับเบิลดำ 3 ใบ = gap เดิม "บับเบิลพื้นมืด conservative" (fat-mask เคยล้างโดยบังเอิญ) (3) p20 บับเบิล "Wait! I'm cum-ming!" irreg=0.35 ชนขอบพอดี (ยุคก่อน fix เดิมก็ preserve มาตลอด)
- **แก้ข้างเคียง:** `chrome-extension/policy.js` เป็นไฟล์ generated จาก TS — a93e3ca แก้ lib แต่ลืม regen; npm run build เพิ่งทำให้ทัน → commit `2c270ff` แยกไว้
- **สภาพระบบตอนนี้:** :8765 รันโค้ด fix (uvicorn PID ใหม่), :3000 รัน standalone build ใหม่ (มีทั้ง chrome fix 02b1731 + eligibility 313c1f0), pytest 310 ผ่าน
- **บทเรียน:** (1) **probe ต้องรันบน detector ที่ production ใช้จริง** — plain vs hybrid ให้คำตอบต่างกันทั้งเคส (2) อย่าวัดผล fix จาก in-process simulation อย่างเดียว — POST job จริงเข้า live service จับ mismatch ทันที (3) start-production.ps1: รันด้วย `-File` จะโยน error เข้า WScript popup (stdout ว่าง), dot-source (`.`) จะไม่รันงานเลย (`InvocationName -ne '.'` gate), และ PS 5.1 + EAP=Stop + native stderr redirect (`2>&1`) = ตายทันทีที่ node พิมพ์ warning ลง stderr — restart-web.ps1 ใน scratch เขียนใหม่ให้จับ error ออก console; **เพิ่ม 02:22**: popup "OCR virtual environment is missing." ที่ผู้ใช้เจอ = ค้างจาก run แรกของผม 01:33 ที่ส่ง `-ProjectRoot F:\Projects\...` แบบไม่ quote → bash กิน backslash (`echo F:\Projects\x` ได้ `F:Projectsx`) → venv check มอง path มั่ว → popup ค้างบนจอ ~45 นาที ทั้งที่ venv มีจริง + ระบบ healthy (Test-Path = True) — path Windows ผ่าน bash ต้อง quote เสมอ (4) next build ที่ถูก kill กลางทางทำ .next/standalone หาย — เช็ก BUILD_ID ก่อน start web (5) การจับคู่ region ก่อน/หลัง fix ที่ region count เปลี่ยน ต้องจับคู่ด้วย rect-overlap ห้ามใช้ index
- **ค้าง/เปิด:** (1) บับเบิลพื้นมืด (P1 บับเบิลดำข้อความขาว) ยัง conservative — ต้องคิดสัญญาณแยก "บับเบิลการ์ดดำ" จากงานศิลป์พื้นมืด (2) ข้อความลายมือแนว irreg≈0.35 ชนขอบ guard (3) `scopedRecognitionImage` dead code ยังค้าง (4) ยังไม่ push (รอจังหวะ "com push" เดิม) (5) ลบ `scratch/detect-recall/app-prefix` + `out-*` วันหน้าได้ (diagnostic artifacts ~เล็ก)

## ระบบตรวจจับข้อความไม่ครบ — bubble rescue ใน text_eligibility (poteto-mode, playbook Bug fix) — 2026-11-15

### Status: commit `313c1f0` (local, ยังไม่ push ตามจังหวะเดิม) — pytest 309 ผ่าน (เพิ่ม 3 เทสต์) — พิสูจน์ด้วย probe pipeline จริงบนภาพผู้ใช้ + เล่ม 638800 หน้า 1/2/20/5/12/30

- **อาการ (ภาพจากผู้ใช้):** หน้าเว็บตูนที่แปลแล้วข้อความบับเบิลเขียว + "Flinch!" ยังเป็นอังกฤษเดิม ไม่มีไทยทับ ("ยังจับได้ไม่ครบ") — แชตเดิม `be1b25f1` ถามเรื่องเดียวกันแล้วแชตขาดก่อนตอบ
- **Root cause (พิสูจน์ด้วย harness จำลอง pipeline จริง CPU-session: detect→refine→protection→eligibility ที่ `scratch/detect-recall/probe.py`):** detector เห็นข้อความครบ แต่ classifier `text_eligibility.classify_eligibility` ติดป้าย **review → preserve** เพราะ `artwork_edge_density` จากศิลป์รอบบับเบิล (แมว/สกรีนโทน) จุด has_sfx_features แล้ว sfx_score ไม่ถึง 0.90 → ร่วงไป REVIEW (บับเบิลผู้ใช้วัดได้ conf 0.434, Flinch! 0.729) — REVIEW = ไม่เคยถูกลบ + ถ้า Gemini ไม่ box ก็ไม่มีไทยเลย
- **ตัวเลข baseline (638800 = เล่มจริงเคยใช้):** p1 review 8/10 regions, p2 3/14, p20 6/8, ภาพผู้ใช้ 2/2 — ที่หลุดเป็นคลาสเดียวกันหมด: "ตัวธรรมดาบนพื้นสว่างร่วมกับศิลป์หนาแน่น" (u≈0.91-0.95, irreg<0.35, edge 0.39-0.67, light≥0.71)
- **แก้ (แคบตามข้อมูล):** เพิ่ม feature `backing_light_fraction` (extractor เก็บค่า light_fraction ที่คำนวณอยู่แล้ว) + guard `bubble_like` = uniformity≥0.55 ∧ stroke_irregularity<0.35 ∧ light≥0.70 → ข้ามสองกิ่ง SFX ไป narration แทน — เสื้อผ้า/งานศิลป์พื้นมืด (เทสต์เดิม clothing) ยัง conservative เพราะ light ต่ำ, SFX ลายมือ (irreg≥0.35) ยัง preserve เหมือนเดิม
- **ผลหลังแก้ (วัดจริง):** ช่วยคืน 7 region → narration-clean ทั้งหมด (ภาพผู้ใช้ 1, p1 4, p2 2, p20 0 = ตรงคำทำนายจาก light-measurement เป๊ะ) — sanity p5/p12/p30: ไม่มี sfx→clean flip, ที่เหลือเป็นข้อความบนงานศิลป์จริง (u<0.55 หรือ irreg≥0.35) ยังแปลทับได้ตาม scope เดิม
- **ที่ยังไม่ครอบ (จดไว้):** (1) ข้อความบนงานศิลป์หนาแน่น (p20 แนวตั้ง 6 region) ยัง review → แปลทับแบบ text-only ถ้า Gemini box มัน (2) บับเบิลพื้นมืดยัง conservative (3) `scopedRecognitionImage` เป็น dead code ไม่มีใครเรียก — ตัดสินใจลบวันหน้า (4) :3000 เป็น build เก่า — เห็น fix ต้อง `npm run build` ใหม่ (fix นี้ฝั่ง ocr-service ต้อง restart uvicorn ด้วย)
- **บทเรียน:** fixture เทสต์สังเคราะห์ที่ uniformity อย่างเดียวแยกบับเบิลกับเสื้อผ้าไม่ออก — ต้องเพิ่มมิติความสว่างเป็นตัวแยก และวัด light_fraction จริงบนหน้าจริงก่อนตั้งเกณฑ์ (เกณฑ์ 0.70 มาจากข้อมูล ไม่ใช่เดา)

## แก้จุดจับบับเบิลลอยไม่ตรงกรอบ (translationOverlay chrome re-anchor) (poteto-mode, playbook Bug fix) — 2026-11-15

### Status: push แล้ว `02b1731` — CI run 43623045857 เขียว (Frontend 5m6s); พิสูจน์บน dev :3001 ด้วยการวัดตำแหน่งจุดจับ vs กรอบ selection สองจังหวะ

- **อาการ (ภาพจากผู้ใช้):** บับเบิลแปลแล้วตอนคลิกเข้าแก้ไข จุดจับวงกลมชมพู + แถบเครื่องมือลอยไม่ตรงกับกรอบข้อความ ("มันไม่เท่ากัน")
- **Root cause (พิสูจน์ด้วย instrumentation + วัด DOM จริง):** จุดจับ/toolbar วางตามมุมของ selection box ใน chrome layer (unscaled) แต่ chrome ถูก re-anchor เฉพาะเมื่อ stage-level เปลี่ยน (MutationObserver บน container เท่านั้น) — เมื่อ selection ขยับภายในกล่องเอง (auto-fit หลังแปลย่อกล่อง 202→57px, font swap, re-measure) จุดจับค้างที่เรขาคณิตเก่า (วัดได้: จุดจับ y=180/262 = ขอบกล่องเก่าเป๊ะ ขณะ wrapper จริง 211-234)
- **แก้:** `updateSelectionFrame` เรียก chrome sync ตาม (rAF-debounced scheduleChromeSync ผ่าน ref ประกาศก่อน bubble loop กัน TDZ — ครั้งแรกก่อน assign เป็น no-op)
- **การ์ดหน้างาน:** ใช้บับเบิลจำลองผ่าน fetch shim (mock /api/translate) บน :3001 — บับเบิลเรนเดอร์ผ่าน pipeline จริงของแอป, คลิกเข้า edit ผ่าน pointer dispatch, วัด handles vs frame สองจังหวะ: ก่อน fix = drift (662,195 หลัง 10s จาก 662,227), หลัง fix = เกาะกรอบเป๊ะทั้งสองจังหวะ (662,230/767,230/767,240/672,250 = มุมกรอบจริง)
- **เจอเพิ่ม (ยังไม่แก้ จดไว้):** (1) restore บางรอบ canvas หน้าดำ + แท็บ Translated/Mask disable (asset โหลดไม่ครบ — บั๊กแยก pre-existing เกิดก่อน fix นี้ ทำให้ chrome ลอยบน geometry พังได้) (2) TDZ `Cannot access 'left' before initialization` ยิงเป็นครั้งคราวตอน restore (intermittent ~1/5 รอบ, harness จับ stack วางไว้แล้ว ยังไม่ตอกย้ำได้) (3) IAB locator click ติด actionability บ่อย — ใช้ evaluate click/CUA พิกัดจาก DOM จริงแทนเสมอ
- **ข้อจำกัด:** :3000 (standalone build เก่า) ต้อง `npm run build` ใหม่จึงเห็น fix; เทสต์อัตโนมัติสำหรับจุดนี้เป็น DOM timing หนัก — ยืนยันด้วยการวัดบนหน้าจริงตาม playbook (ข้าม failing-test-first ตามข้อยกเว้น integration-heavy)

## ดึงเซฟ My Hentai Fantasy จากมือถือ (poteto-mode) — 2026-11-15

### Status: เสร็จ — adb pull 146 ไฟล์ 213MB ลง `E:\Phone_Backup\MyHentaiFantasy_Saves_2026-11-15\myhentaifantasy_files` นับตรงมือถือ 146/146 — **ต่อ: ย้ายเข้าเวอร์ชัน PC แล้ว (slot + หน้า 11, persistent ค้างรอปิดเกม)**

- เกม = Ren'Py (My Hentai Fantasy / EmiyaSanz) บนมือถือมี 2 packages: `com.myhentaifantasy` (เก่า, มีเซฟจริง 146 ไฟล์ เซฟใหม่สุด 2026-11-01 21:46) และ `com.emiyasanz.myhentaifantasy` (ใหม่, ยังไม่มีเซฟ มีแค่ log + acceptance marker) — /data/data (shared_prefs) อ่านไม่ได้ (non-root) แต่เซฟอยู่ /sdcard ครบ
- ของที่ได้: `saves/sync/*.save` (slot 1-1..10-4 + auto-1..10 + _tracesave รวม) + `persistent` (276KB, Ren'Py zlib binary) + security_keys.txt + upgraded.txt + log/traceback
- **ย้ายเข้า PC (ต่อรอบเดียวกัน):** PC = `F:\Downloads_Archive\Games\emiyasanz.com MyHentaiFantasy-0.18.1-win\...` (Ren'Py 8.2.3, portable saves ใน `game/saves` + mirror ที่ `AppData\RenPy\MyHentaiFantasy-1667092547` เขียนคู่กันทุกไฟล์) — **เซฟมือถือทุกไฟล์เป็นเกมเวอร์ชัน 0.13, PC เป็น 0.18.1** (อ่าน `_version` จาก json entry ใน zip save; script version ตรงกัน (8,2,3) ทั้งคู่) — ผู้ใช้เล่น PC สดตอน import (saves เปลี่ยนระหว่าง cp ตัวแรกพัง 1 ครั้ง) → วิธี: backup ครบก่อน (`F:\Downloads_Archive\Games\_unlock_backup\myhentai_pc_saves_backup_20261115\` game 14 + appdata 26 ไฟล์) แล้วใส่ slot 1-1..10-4 (50 ไฟล์, ทับ PC 1-1 ที่เซฟเมื่อกี้) + phone auto-1..10 เปลี่ยนชื่อเป็น **หน้า 11** (`11-N-LT1.save`) ไม่ทับ autos ที่เกมกำลังเขียน → ยืนยันทั้ง 2 ที่เก็บ 68 ไฟล์ตรงกัน ไม่มี tracesave หลุด
- **ค้าง:** persistent ของมือถือ (276KB unlock เยอะกว่า PC 12KB) **ยังไม่สลับ** เพราะเกมเปิดอยู่จะเขียนทับเองตอนออก — รอผู้ใช้ปิดเกมแล้วค่อยสลับ (backup มีครบ)
- **เปิด:** เซฟ 0.13 โหลดใน 0.18.1 อาจเตือน/โหลดไม่ขึ้นบาง slot (คนละเอนจิน 8.4/8.2.3 แต่ script version ตรง) ถ้าพังทางเลือก = หา PC build 0.13 มาติดตั้งคู่กัน
- **ต่อ (ผู้ใช้บอกมือถือมีเวอร์ใหม่):** dumpsys ยืนยัน — ตัวเก่า versionName **0.13** (เซฟจริงทั้งหมด), ตัวใหม่ `com.emiyasanz.myhentaifantasy` versionName **1.0** (ติดตั้ง 2 พ.ย., Ren'Py 8.2.3 เหมือน PC, ยังไม่มีเซฟ) → push เซฟ 0.13 ทั้งชุด 144 ไฟล์ (slots ถึงหน้า 13 + autos + persistent + security_keys + upgraded) เข้า `Android/data/com.emiyasanz.myhentaifantasy/files/saves/` ยืนยันบน remote ครบ — ทดสอบโหลดในเกม 1.0 ค้างที่ผู้ใช้ (กลับคืน = ลบโฟลเดอร์ saves ของ package ใหม่) ข้อพบ: phone slots จริงถึงหน้า 13 ทับกับ autos-เปลี่ยนชื่อ-หน้า 11 บางตัว → PC หน้า 11 = phone autos (ล่าสุด), หน้า 12-13 = phone slots เดิม

---

## ปลดล็อก CG + โกงเกม 5 ตัวใน F:\Downloads_Archive\Games (poteto-mode) — 2026-11-13

### Status: เสร็จ 4/5 เกมแบบเต็ม + เกม 5 (Unity) โกงเงินถาวรแบบ patch binary — CG รวม 2,406 ภาพดึงออกที่ `_CG_Unlocked\` — เครื่องมือ+backup ทั้งหมด `C:\Users\PC\Downloads\_unlock_tools` (อ่าน README.md)

- **ที่ทำ:** (1) สำรวจเอนจินทั้ง 5 เกม: MZ 2, MV 2, Unity IL2CPP 1 (2) **Stranded with You** แก้เซฟโดยตรง (mz_save.js — MZ save = pako.deflate เขียนเป็น UTF-8 ของ binary string ไม่ใช่ raw deflate): สร้าง file1 + patch autosave, เปิดสวิตช์ 241-260+341-345 = 回想 1-25 (ที่มา: CE 507 "回想全開放用イベント" ในเกมเอง) + โกง 体力/精神力/好感度999/関係性4/ของ 999 — verify decode ครบ 25 สวิตช์ (3) **RJ01661359** ผ่าน NW.js CDP: `commandNewGame()` จริง → เปิดสวิตช์ gallery 8 เซ็ต (12,14,15,16,17,21,22,24 อ่านจาก CE_17_Gallery) + BadendUnlocked + Corruption=100 → saveGame(1) → verify decode (4) **RJ01555414 + SexLife** NW.js รีแพ็กเก่าตัด remote debugging (ลองทั้ง flag และ chromium-args) → เปลี่ยนไปเขียนปลั๊กอิน `_ZCheatStart.js` hook setupNewGame (เงิน/รัก/เลเวลเต็ม/loan=0/rank6, หา var id จากชื่อ) + register ใน plugins.js + JSON validate (5) ดึง CG ทุกเกม ≥800x600: 643+570 (png เปล่า) + 155 (ถอดรหัส MZ .png_ ด้วย encryptionKey ใน System.json — verify PNG 1920x1080) + 1038 (recursive incl. Kaisou_ thumbnail) (6) **Peeping Dorm Manager (Unity IL2CPP)**: เซฟ SystemSave.dat = base64 custom crypto (ไม่ใช่ MM Encrypt/Rijndael/AesTransform/bcrypt — hook แล้วไม่ยิง) → เปลี่ยนยุทธ์: REA inspect_il2cpp_metadata ผูก binary หา `LuXuan.Character.CharacterWallet` → อ่าน machine code ยืนยันเงินเป็น float @field 0xD8 → **patch GameAssembly.dll**: get_OwnMoney คืน 999999.0f + IsAffordable คืน true → เปิดเกมจริงหลัง patch ไม่ crash
- **backup ครบ:** stranded file0, package.json, plugins.js ทั้ง 2 เกม, GameAssembly.dll.orig (คืนของเดิม = copy ทับ), ปิดโกง MV = ลบ entry _ZCheatStart ใน plugins.js
- **บทเรียน:** MZ save codec UTF-8 binary-string / NW.js เก่าตัด devtools ให้ใช้ปลั๊กอินแทน / Unity เซฟเข้ารหัสเองให้ patch runtime method แทนการถอดเซฟ / REA metadata binding ให้ address ครบ 120k methods — ไม่ต้องรอ Ghidra (DLL 51MB วิเคราะห์เป็นชั่วโมง) / Frida ของ REA เป็น API ใหม่ (ไม่มี Module.findExportByName static, ไม่มี btoa) / hook WriteFile+backtrace ใช้ Backtracer.FUZZY ได้ frame มั่ว อย่าเชื่อ
- **รายละเอียด:** C:\Users\PC\Downloads\_unlock_tools\README.md

### เพิ่มรอบ 2026-11-14: เร่งความเร็วเกม + เหตุโฟลเดอร์เครื่องมือถูกลบ

- **Fast-forward:** เขียนปลั๊กอิน `_ZFastForward.js` (กด F ค้าง = 4 เท่า, override SceneManager.updateMain รองรับ MV/MZ) ติดตั้งครบ 4 เกม RPG Maker + validate JSON — **พิสูจน์บนเกมจริง** RJ01661359 ผ่าน CDP: keyMapper mapped, wrapper ทำงาน, 1 call = 4 ticks / 3 calls = 12 ticks (frameCount delta ตรง design)
- **เหตุการณ์ถูกลบ:** โฟลเดอร์ `C:\Users\PC\Downloads\_unlock_tools` (เครื่องมือ+backup ทั้งหมด) **ถูกลบทั้งก้อน** ระหว่างสองรอบแชต — สาเหตุไม่ทราบ (ต่อเนื่องกับปริศนาการลบไฟล์ใน Downloads_Archive\Games ที่แชต backup มือถือจดไว้) ของบน F: ทั้งหมดยังอยู่ครบ (ตรวจซ้ำจริง: เซฟ/ปลั๊กอิน/patch bytes/CG) — **ย้าย backup ไป `F:\Downloads_Archive\Games\_unlock_backup`** พร้อม `revert_gameassembly.js` (คืน DLL จากไบต์ต้นฉบับที่จดไว้ใน context เพราะ backup เดิมหาย) + README ใหม่; อย่าวางของถาวรใน Downloads อีก
- **Bash tool พังทั้ง session** (`spawn bash.exe ENOENT` แม้ bash.exe ยังอยู่บนดิสก์และ cwd มีจริง) — ทำงานต่อด้วย node_repl + Read/Write/Edit; node_repl = kernel ใหม่ทุก call (state ไม่คงข้าม call), ไม่มี global WebSocket (เขียน MiniWS บน net socket), worker ตายถ้า evaluate `process.exit` ของ game page แบบ sync (ให้เกม setTimeout exit เอง)

---

## รีวิว superk-textless-pair-matcher-fixed.patch (Downloads) — 2026-11-13

### Status: สรุปคือ **ไม่เอา** — แก้แล้ว 2 จุดย่อย แต่จุดตาย 2 จุดยังอยู่ครบ พิสูจน์ซ้ำบน worktree สะอาดที่ b59280e; main มีของที่สมบูรณ์กว่าอยู่แล้ว (ebc104d+7cdec96+c167e34, CI เขียว)

- **ที่เขาแก้ได้จริง (ยืนยันผ่านเทสต์):** (1) register ครั้งใหม่ revoke cleanUrl เก่าก่อนทับ — ปิด leak (2) matcher รอบ abort ผลักหน้าที่เหลือกลับ filteredPages ทั้งหมด + เพิ่มเทสต์ abort (vitest 3/3 ผ่านบน worktree)
- **ที่ยังพัง (พิสูจน์ซ้ำจริง):** (F1) api.py ยังใช้ `jobs._pipeline_instance` — `jobs` ยังไม่ถูก import เพิ่มแต่ครอบ threading.Lock ที่ไร้ประโยชน์ → TestClient ได้ HTTP 500 `NameError: name 'jobs' is not defined` ซ้ำเป๊ะ; (F2) literal ยังมี status/stage เกิน + ขาด required 6 field → tsc TS2353 ยืนยันซ้ำ; (F3) ยังไม่มีสายเรียก; ยังไม่ persist (reload หลุด clean) ยังไม่มี fingerprint (prepare จะรัน clean จริงทับ textless base); ruff 9 errors (pre-push จะตัน)
- **วิธีทดสอบ:** `git worktree add --detach scratch/fixed-patch-check b59280e` + apply แพตช์ + junction node_modules → tsc / TestClient / vitest / ruff ตรงจุด แล้วเก็บ worktree (ลบ junction node_modules ก่อน recursive delete กันไล่ลบ node_modules จริงของ main; metadata `.git/worktrees/manga-translator1` ค้างจาก handle ก็เก็บแล้ว)
- **สรุปให้ผู้ใช้:** แพตช์ตัวนี้ทิ้งได้ — ของใน main ครอบทุกอย่างที่เขาแก้และกว้านั้น (persistence + fingerprint + wiring + เทสต์ endpoint/hook + CI เขียว) ถ้าจะบอกผู้โปรดิวซ์ ให้ชี้ commit ebc104d..c167e34 เป็นคำตอบ

## Backup มือถือ Redmi Note 11 → E:\Phone_Backup + สแกนไฟล์ซ้ำทั้งก้อน (poteto-mode) — 2026-11-13

### Status: เสร็จ — คัดลอกของใหม่เข้าโครงเดิมครบ + รายงานซ้ำ 395 กลุ่ม/135.7MB ถูกเก็บไว้ ผู้ใช้ตัดสินใจ **ไม่ลบอะไรทั้งสิ้น**

- **ที่มา:** ผู้ใช้ถามว่าเห็นมือถือไหม → เสียบ Redmi Note 11 แบบ MTP เดิม คัดลอกผ่าน Shell COM ช้าและค้างที่ Download ผู้ใช้กดเร่งความเร็ว → สรุปเปิด USB Debugging แล้วใช้ adb แทน
- **ที่ทำ:** (1) ติดตั้ง platform-tools ที่ `F:\tools\platform-tools` (adb 37.0.1) (2) `adb pull` DCIM/Download/Pictures/Documents = 1,205 ไฟล์ 255MB ใน 17.8 วิ (13.7 MB/s — เทียบ MTP ค้าง 20+ นาที) (3) merge เข้าช่องโครงเดิมด้วย robocopy /MT: Internal_Screenshots 235 ไฟล์ (+17), Internal_Download +26, Internal_Documents (ใหม่), Pictures แยกแอปเข้า 03_Social 23 โฟลเดอร์ (4) ลบ staging (_stage_2026-11-13, _adb_2026-11-13) เหลือโครงจริงสะอาด (5) สแกนซ้ำ SHA256 ทั้ง 17,826 ไฟล์แบบ tier: จัดกลุ่มขนาดก่อนแล้วแฮชเฉพาะ collision (1,546 ไฟล์)
- **ผลสแกนซ้ำ:** 395 กลุ่ม เสียพื้นที่ 135.7MB — ใหญ่สุด `coffee time.m4a` ซ้ำ 40.9MB ใน 08_งานเก่า, รองลงมา LINE jpg 3.6MB + facebook zip 3.5MB, ส่วนใหญ่คือ FB_IMG บันทึกซ้ำคนละชื่อ (590 ไฟล์ใน 03_Social) และเซฟเกม saves\sync ตามระบบเกม (ห้ามแตะ) — รายงานฉบับเต็ม `E:\Phone_Backup\dup-report-2026-11-13.txt`
- **บทเรียน:** (a) .ps1 เขียนด้วย Write tool ไม่มี BOM → PowerShell 5.1 อ่านเป็น ANSI ตัวอักษรไทยในพาธเพี้ยนหมด — แก้ด้วยหาปลายทางผ่านชื่อไฟล์ ASCII ลูก (Internal_Screenshots ฯลฯ) ห้ามฝัง literal ไทย (b) Git Bash แปลง `/sdcard` เป็น `C:/Program Files/Git/sdcard` — ต้อง `MSYS_NO_PATHCONV=1` หน้า adb (c) แพตเทิร์น `@($map[$k]) + $v` นับ $null ตัวแรกซ้ำทั้งสองจุด (bySize และ hashes) ทำให้คิดว่าต้องแฮช 34,327 ไฟล์ — guard ContainsKey ก่อนเสมอ (d) Sort-Object ชื่อ property บน hashtable เงียบผ่าน ใช้ script-block `{ $_.waste }`
- **ของที่ผมเห็นบนมือถือ (รูปล่าสุด):** สกรีนช็อตวันนี้ 12:12 แคปโฆษณา Manga UP! (Boyish Girlfriend) บน YouTube, 7 พ.ย. แคปหน้าเตือนเข้าสู่ระบบ Facebook, ใบงาน 2-3 พ.ย. ใน Download
- **ค้าง/เปิด:** ไม่ลบซ้ำตามคำตัดสินผู้ใช้; กล้อง DCIM/Camera ว่าง; scrcpy ยังไม่ได้ติดตั้ง (ดูหน้าจอมือถือยังไม่เปิดใช้)
- **เพิ่มรอบ 14 พ.ย.:** ผู้ใช้ขอ snaptube + My Phone เพิ่ม — มือถือหลุด adb หลังถอดสาย (ยัง MTP OK) ใช้ watcher loop รอกลับมา → adb pull snaptube 78 ไฟล์ 987MB + My Phone 250 ไฟล์ 1.3GB (15-17MB/s) → merge กฎ name-skip เข้า `04_Snaptube\SD_snaptube` และ `05_มีเดียอื่นๆ_แอปและเกม\My Phone_SD` (ตั้งชื่อ _SD แยกแหล่งที่มาตามแนว Facebook_SD) นับยืนยัน 78/250 เป๊ะ staging เหลือ 0 — แบ็กอัป SD จบหมด เหลือเจตนาข้ามอย่างเดียวคือ Android 21.5GB
- **ตรวจซ้ำรอบสอง + ลบตัวสำเนาวันนี้ (ผู้ใช้เลือกลบ):** สแกน SHA256 แยกของดึงวันนี้ vs ของเก่า 3 ขอบเขต พบซ้ำที่เกี่ยวข้อง ~14GB — Phone_Backup 291 กลุ่ม (snaptube/งานเก่า ซ้ำแบ็กอัป 19 ก.ย.), F:\Doujin 4,757 กลุ่ม (SD ZIP/Doujin/PDF = re-download ของที่จัดใน 01_Games/04/Pixiv_Fanbox_Originals ไปแล้ว + rar Tropical Chase ผมดึงซ้ำเองสองรอบ), VDOHEN 1 กลุ่มจริง 204MB — ลบตามกฎ **เก็บตัวที่เก่าที่สุดในกลุ่มเสมอ + ลบเฉพาะไฟล์ในหน้าต่างเวลาที่ pipeline เขียนจริง** (กันโดนไฟล์ user ที่ mtime อนาคต เช่น Pixiv_Fanbox_Originals 11-24) ผ่าน trash ย้ายก่อนทิ้ง + log คู่ DELETED/KEPT ทุกไฟล์ → **ลบไป 5,310 ไฟล์ คืน ~14GB** (Phone_Backup 328 ไฟล์ 2.4GB, DoujinF 4,981 ไฟล์ 11.3GB, VDOHEN 1 ไฟล์ 204MB) trash ยืนยันจำนวนเป๊ะแล้วเท ไม่มีของค้าง — log เต็ม `E:\Phone_Backup\deleted-dupes-2026-11-14.txt`
- **บทเรียนรอบลบซ้ำ:** (k) PowerShell คลี่ array ซ้อนชั้นเดียว `@(@('a','b'))` เมื่อ bind เข้า param → หน้าต่างเวลาเดี่ยวพัง (อ่านได้ 0001-01-01) ใช้ unary comma `,@('a','b')` (l) อย่าชี้ trash path เดียวกันจากสอง scope เพราะนับซ้ำจน mismatch หยุดเทถัง (m) กลุ่มที่ทุกตัวเป็นของ pipeline (rar ดึงซ้ำเอง) เก็บ oldest ลบที่เหลือ (n) ไฟล์ user มี mtime อนาคตได้จาก zip ต้นทาง — ห้ามใช้ mtime ล้วนตัดสินใจลบ
- **ตรวจพื้นที่ C: + ย้ายแอป (15 พ.ย.):** สแกน C: เจอ `AppData\Local\Google` โชว์ 518GB = **sparse file ปลอม** (userdata.img ของ Google Play Games: logical 512GB แต่ on-disk แค่ 1.29GB — ต้องวัดด้วย GetCompressedFileSizeW จึงเห็นความจริง) และ robocopy ต้องใส่ /XJ กัน junction loop ใน AppData (Users โชว์ 702GB ปลอม) — ล้างแคชปลอดภัย (CrashDumps/Temp/puccinialin/D3DSCache) คืน 6.5GB — **PrismLauncher ย้ายสำเร็จ + ผู้ใช้ยืนยันหน้าจอจริง 4 อินสแตนซ์ + playtime 14h ครบ**: กลไก portable จริงของ Prism 11.1.1 (จากซอร์ส tag 11.1.1 Application.cpp L403-413) = มีโฟลเดอร์ `UserData` หรือไฟล์ `portable.txt` ข้าง exe เท่านั้น (เดา "data folder" ผิดมาก่อน — log line `data/../qtlogging.ini` หลอก) จบเกมด้วย `portable.txt` + ข้อมูลทั้งหมดข้าง exe (`F:\Prism Minecraft\PrismLauncher`: instances 4 + assets/libraries/java + cfg ไม่มี BOM + accounts.json) — **เปิด Minecraft ผ่าน exe ตัวนี้เท่านั้น ห้ามใช้ shortcut Prism เก่าบน Start Menu** (ตัวติดตั้ง C: เหลือโครงเปล่า 3.1GB บน C: — ยังไม่ได้ลบ รอผู้ใช้) — **hermes 10GB ย้ายด้วย junction** (`C:\...\Local\hermes` → `F:\MovedFromC\hermes`, robocopy /MOVE ทำให้ attempt ถัดไป rc=16 ERROR 2 "Accessing Source Directory" = ต้นทางถูกลบไปแล้ว ไม่ใช่ความพัง) — **ปริศนา F:\MovedFromC\hermes 69k ไฟล์ไม่ใช่ฝีมือผม** (สคริปต์ย้ายถูกผู้ใช้ปฏิเสธแล้วมันยังเกิด — ผู้ใช้ยืนยันไม่ได้ทำ ตัวลบทิ้งหลังยืนยันนิ่ง 2 จุดเวลา) — **C: ว่าง 16 → 41 GB (+25GB ในวันเดียว)** ค้าง: Roblox 5.8GB (รอปิดเกม), .minecraft 8.1GB (รอยืนยัน), ลบ shortcut/โครงเปล่า Prism ตัว C: (รอยืนยัน)
- **.minecraft ย้ายด้วย junction ตาม (15 พ.ย.):** `C:\...\Roaming\.minecraft` 20,809 ไฟล์ 8.1GB → `F:\Prism Minecraft\.minecraft` + junction กลับ (นับยืนยัน 3 จุด = 20,809 ตรงเป๊ะ, เซฟโลก 7 โลก + backups ครบ) — ของสำคัญคือ saves 0.85GB + backups 0.84GB ที่เหลือ assets/versions/libraries 6.4GB โหลดซ้ำได้ — **C: ว่าง 16 → 48.1 GB (+32GB ในวันเดียว)** ค้างเหลือ: Roblox 5.8GB (รอปิดเกม), ลบ shortcut/โครงเปล่า Prism ตัว C: (รอยืนยัน)
- **นำเข้า .minecraft เป็นอินสแตนซ์ Prism (15 พ.ย.):** สร้าง instance "Minecraft เก่า (Fabric 1.21.4)" จาก .minecraft เดิม (โปรไฟล์หลัก = Fabric 0.16.10 + MC 1.21.4, mods InventoryProfilesNext/fabric-api/libIPN) — เขียน mmc-pack.json + instance.cfg เอง + ก๊อป saves 7 โลก/mods/resourcepacks/shaderpacks/config/options.txt/backups เข้า .minecraft ของอินสแตนซ์ (Prism จะดาวน์โหลด loader/MC components เองตอนเปิดเกมครั้งแรก) — **พลาดซ้ำ: ใส่ literal ไทยใน .ps1 จนชื่อโฟลเดอร์กลาย** แก้ด้วย [char]0x0E40... codepoints ตรง ๆ ✓ ยืนยันด้วย ls และ Prism โหลด "Instances loaded"
- **SD card (ต่อท้ายรอบเดียวกัน):** สำรวจ `/storage/E77F-FCCA` ~93GB (Download 61GB = videos 24.9 + PDF 9.8 + ZIP 7.9 + MEGA 5.3 + แปลไทย 3.1 + Doujin 2.4, Android 21.5GB, DCIM 8.7GB) — ผู้ใช้เลือกสำรองเฉพาะกล้อง/Facebook/สกรีนช็อต → adb pull 11,474 ไฟล์ ~8.5GB (Camera 922 ไฟล์ 6.4GB 374 วิ, Screenshots 482 ไฟล์, Facebook 10,070 ไฟล์ 1.8GB) เข้าช่อง `SD_Camera` (988 ไฟล์), `SD_Screenshots` (482), `Facebook_SD` (10,070 ไฟล์ + อัลบั้ม "ของดีย์~~" ตามเดิม)
- **SD Download 61GB → เข้าโครงที่ผู้ใช้จัดไว้ (ผู้ใช้เลือก 3 fork):** videos→E:\VDOHEN, เกม/APK→01_Games, MEGA Downloads→03_VTuber โดยกฎที่ผู้ใช้กำหนด = **"เก็บของ F: เดิมทั้งหมด" → robocopy /E /XC /XN /XO คัดลอกเฉพาะชื่อที่ปลายทางยังไม่มี ไม่เขียนทับ/ไม่ลบเด็ดขาด** ที่เหลือ mapping มั่นใจเอง: PDF+PDF หลวม→06, ZIP+zip หลวม→07, แปลไทย→05, Doujin→04, Nh→_Torrents, P/gif17/Zani/Minecraft→_Loose_Images, xml→_System_Presets, d03→07, งานเก่า+Supachai pdf→Phone_Backup Internal_Documents
- **ผลจริง (นับยืนยันทุกด่าน):** 06 1,107, 07 2,226, 05 2,189 (pull 2,077 ไฟล์), 04 9,112, 03 756, 01_Games 7,923, _Loose_Images 419, _System_Presets 15, _Torrents 449, VDOHEN 472 ไฟล์ (+195 คลิป 25.5GB 16.4MB/s), ไฟล์หลวม 192/192 สำเร็จหลังแก้ CRLF, staging บน F:/E: เหลือ 0, /sdcard/_tmp_stage เก็บกวาด — **ต้นทางบน SD ไม่ถูกลบ/ย้าย (copy เท่านั้น)**
- **ปริศนา desktop.ini 83 ตัว (ปิดจบ):** หลัง merge พบ Tropical Chase ขาด desktop.ini 83 ตัวเท่านั้น (เนื้อหาเกมครบ 100% — ogg_ 604/604 ตรงมือถือ) — Defender พ้นข้อกล่าวหา (event log ไม่มี 1116/1117), ทดสอบ adb pull+robocopy แยกตัวเก็บ desktop.ini ได้ปกติ, โครงซ้อนสองชั้นบน F: = โครงจริงบนมือถือเป๊ะ, ผู้ลบหาตัวไม่ได้จากหลักฐาน (recycle bin มีรายการลบโฟลเดอร์เกม sha512 จาก Downloads_Archive\Games ช่วง 22:46 ตรงกับช่วงที่แชตคู่ขนานทำงานปลดล็อก CG) — **ดึง desktop.ini กลับจากมือถือครบ 83/83 → Tropical Chase ตอนนี้ 1,739/1,739 เท่าต้นทางเป๊ะ**
- **บทเรียนเพิ่มรอบนี้:** (e) ฟังก์ชัน bash ที่เรียกต้องนิยามจริง — รอบแรกลืมนิยาม M ทำ merge หลุดทุกด่าน (pull ไม่พัง แก้ merge-only ต่อได้) (f) adb shell คืน exit 0 แม้คำสั่ง device ล้ม — ต้องตรวจด้วย du/นับไฟล์จริง (g) ผล adb shell มี \r ต่อท้าย → tr -d '\r' ก่อนใช้เป็นรายชื่อ (h) MSYS_NO_PATHCONV ต้อง export ทั้ง script ไม่ใช่แค่ inline (i) GCI -File ไม่ใส่ -Force ข้าม hidden (j) โฟลเดอร์ "sha512_archive" = เกม Ren'Py ห่อตัวตรวจสอบ, desktop.ini ในนั้นเป็นมาร์กเกอร์ ไม่ใช่ไฟล์เกม

---

## Feature build: หน้าตรวจซับ video-translator-app เป็นโครง C ขั้น 4 จริง (poteto-mode, playbook Feature) — 2026-11-12

### Status: เขียว gate 25 ไฟล์ + build + พิสูจน์บนหน้าจอจริง (inject วิดีโอจริง + ซับจริง) — ยังไม่ commit

- **ที่มา:** ผู้ใช้ยืนยันท้ายรอบต้นแบบ "ทำให้เป็นหน้าจริงเลย ไม่ต้องมี stepper" → playbook Feature รื้อ workspace เดิมของ video-translator-app มาเป็นโครง C ขั้น 4 ตามต้นแบบที่อนุมัติ (หัวแถวกระจกคงเดิมเพราะภาพจริงของแอปอยู่แล้ว)
- **ที่ทำ:** (1) pipeline เพิ่ม `onChunkStatus` รายท่อนสถานะ terminal เท่านั้น (ลองผิดระหว่างทางไม่ยิง — เทสต์กำหนดพฤติกรรมนี้) (2) `page.tsx` รื้อ grid เดิม: head-row h1+ไฟล์+สรุปสวิตช์, strip ท่อนจริงรายชิ้น (queued/done/failed พร้อม title tooltip), stage card เดียวรวม VideoPlayer+Timeline, คอลัมน์ขวาเป็น task cards (ไฟล์ใหญ่/error/ท่อนล้มเหลว+ปุ่มแปลซ้ำ) แล้วตามด้วย SubtitleEditor ในกรอบ cue-panel, footer ปุ่ม primary เข้า ExportModal; stepper ไม่มีตามสั่ง (3) ปรับสี SubtitleEditor/การ์ด cue เข้าพาเลตต์ C
- **บั๊กที่จับได้:** เทสต์ร่างของผมคาด [0,'failed'] จาก attempt ระหว่างทาง — ดีไซน์ยิงเฉพาะ terminal จึงแก้เทสต์ไม่ใช่โค้ด; dev server :3001 ตัวเก่า stale (PID 29324) และมีตัวรีสตาร์ทใหม่ (33752) กลับมาเอง — Next 16 ล็อกห้ามรันสองตัวต่อโปรเจกต์ ยืนยันบน :3001 ที่โค้ดใหม่แทน
- **หลักฐาน (หน้าจริง):** สร้าง mp4 ด้วย ffmpeg testsrc 40s → ยิงเข้า IndexedDB `video_translator_db` + ซับจริง 6 cues ลง localStorage ผ่าน evaluate บน :3001 → แอปกู้คืนเอง (auto-restore + keepSubtitles) และหน้าใหม่เรนเดอร์ครบ: stage card มีวิดีโอ+ซับ overlay คาราโอเกะ, Timeline ในการ์ด, การ์ด แปลภาษาอื่นปน (1) + ซ่อมช่วงที่ขาด (1) มาจากข้อมูลจริง, strip ซ่อนเพราะยังไม่รัน (run-state UI), มือถือ 390×844 กอดกันสวยไม่มีล้น; gate 25 ไฟล์ผ่าน + next build ผ่าน
- **ข้อสังเกตรอตรวจ:** hasLanguageLeakage ติดป้ายภาษาอื่นปนบนซับไทยล้วน (false positive?) — งานเก่า ไม่ใช่ regression รอบนี้
- **ยังไม่ commit:** ผู้ใช้เป็นคนกำหนดจังหวะ; รายละเอียด: F:\Projects\video-translator-app\docs\AI-WORKING-NOTES.md

---

## Feature build: textless pair matcher จากแพตช์ภายนอก แก้ F1-F3 + wire ครบ + E2E ผ่าน (poteto-mode, playbook Feature) — 2026-11-12

### Status: push แล้ว b59280e..c167e34 (3 commits รวม ruff import-order fix c167e34) — CI run 43268492908 เขียวหลัง rerun 1 ครั้ง (เทสต์จับเวลา workspaceExportEligibility flake บน CI: 202ms vs ท้องถิ่น 430ms, ท้องถิ่นผ่าน 18/18 ซ้ำ); :3000 standalone build เก่ายังไม่มีฟีเจอร์นี้จนกว่าจะ npm run build ใหม่

- **ที่มา:** ผู้ใช้ส่งแพตช์ E:\VDOHEN\superk-textless-pair-matcher.patch ให้รีวิว (รอบก่อนพบ F1 endpoint NameError / F2 register ผิด spec / F3 ไม่มีสายเรียก) แล้วสั่ง "เริ่มทำได้" — ทำตาม playbook Feature: how-explorer (import flow) + trace เอง (result lifecycle, translationScope, scopedRecognitionImage, projectStore) → delegate poteto-agent เจ้าเดียว → รีวิว + gate + E2E เอง
- **แก้ F1:** api.py:599 เป็น `store._pipeline()` (pattern บ้าน 437) — TestClient ยิงยืนยัน 200 + match true ด้วย detector จริง
- **แก้ F2:** registerTextlessCleanResult ใหม่ (useCleaning.ts) — ใช้ replaceResult (ไม่ leak blob เดิม), fingerprintBlob ของบ้าน, blank removal mask (restore path บังคับมี mask; ว่าง=fill-black ตามสัญชาติญาณแอป), ครบ required 6 field, ลบ status/stage, persist ด้วย revision ของ pageToken; clear ใช้ revokeResult + guard preparedIdentity
- **แก้ F3 (wire):** processFiles จบ import → สแกนคู่ background ref-guarded (dynamic import matcher, fail-open, abort rethrow) → ถอดหน้า textless ด้วยกฎ pagination/blob-cleanup ของ handleDeletePage (batch) → queue pendingTextlessMatches → controller effect register + toast ไทย (`จับคู่หน้า textless ได้ N คู่ — ใช้ภาพ no-text เป็นพื้นหลังแล้ว`); translation prepare โดน cleanPage cache (fingerprint ตรง) จึงใช้ textless base โดยไม่ยิง job จริง; scope ว่าง = แปลได้ทุกจุด (trade-off: เสียการคุม SFX เฉพาะหน้า matched — รับไว้)
- **การ์ด E2E (dev :3001 + ocr-service 8765 โค้ดใหม่):** drop คู่สังเคราะห์ (ศิลป์เดียวกัน มี/ไม่มีบับเบิล "OHAYO!!" — สร้างด้วย sharp ใน scratch/textless-e2e) → import toast 2 หน้า → fetch interceptor เห็น POST /v1/detect/textless-pair 200 → หน้า 2→1 (textless ถอด) → แท็บ Clean แสดงภาพไร้บับเบิล ✓ ไม่มี console error
- **บทเรียน debug:** :3000 คือ `.next/standalone/server.js` (build เก่า ไม่มี hot reload) — ครั้งแรกเทสต์บน :3000 จึงเงียบทั้งรอบ ต้องแยกด้วย fetch interceptor (fetches: [] = สแกนไม่ถูกเรียก) แล้วเปิด next dev -p 3001 แทน; IAB locator click ยังติด actionability (ใช้ CUA พิกัด), screenshot timeout ครั้งแรก (รอแล้วยิงใหม่)
- **writer คู่ขนานรายไฟล์:** ระหว่าง delegate ทำงาน มีอีกแชตเขียน lib/bubbleLayoutOptimizer.ts, lib/languagePolicy.ts, lib/translationOverlay.ts, src/app/api/translate/handler.ts, tests/translation/languagePolicy.test.ts, docs/AI-WORKING-NOTES.md — ไฟล์ไม่ทับกับฟีเจอร์นี้เลย จึง commit เฉพาะ 12 ไฟล์ของฟีเจอร์ ปล่อยชุดอื่น uncommitted ตามเดิม
- **หลักฐาน:** tsc 0 error, eslint 0 error (3 warning pre-existing — delegate ยืนยันด้วยการ lint git show HEAD), vitest 289 ไฟล์ 2368 เทสต์ผ่าน (รวม hook register/clear/cache-hit/leak ใหม่ 4 + abort rethrow), pytest 306 ผ่าน 3 skip (รวม endpoint test ใหม่ 2 ด้วย stub pipeline_factory)
- **ค้าง/เปิด:** push รอผู้ใช้ (ตามจังหวะเดิม); :3000 ต้อง rebuild จึงเห็นฟีเจอร์; คู่ที่ข้ามรอบ import (texted มาก่อน textless คนละรอบ) ยังไม่จับ; เกณฑ์ 0.72/4% ยังไม่พิสูจน์บนคู่เล่มจริง; clearTextlessCleanResult ยังไม่มี caller และ guard ไม่ match ผลที่ restore แล้ว (ทิ้งไว้ตามรายงาน delegate)

## ต้นแบบ UI ใหม่ Subtitle Studio (video-translator-app) 3 แนว + switcher (poteto-mode, playbook Prototype) — 2026-11-12

### Status: จับภาพจริงผ่านทั้ง 3 แนวบนจอใหญ่ 1440×900 และมือถือ 390×844 — รอผู้ใช้เลือกแนวเพื่อส่งเข้า Feature build (ต้นแบบ throwaway)

- **ที่มา:** ผู้ใช้ขอ "ออกแบบ ui ทั้งหมดใหม่" ในแชต video-translator-app (ต่างจากงาน superk-ui-redesign-proto ของแชตอื่น) — เขียนเองทั้งหมดตามบทเรียนลิมิตคอนเคอเรนซี, ไฟล์อยู่ใน repo `scratch/ui-redesign-video-2026-11-12/` (index + variant-a/b/c, single-file HTML, ฉาก demo เป็น SVG ฝังในไฟล์ ไม่มี dependency)
- **3 แนว:** A Cinema Immersion (ผืนภาพเต็มจอ คอนโทรลลอย capsule รางซับขวา ยุบเป็น bottom sheet บนมือถือ), B Pro Console (NLE หนาแน่น: ลิสต์-เวที-inspector 3 ช่อง + timeline เต็มความกว้างมี cue blocks/gap blocks/waveform + status bar โชว์ chunks/ETA/workers/failed + mobile tabs), C Guided Flow (stepper 5 ขั้น แสดงขั้นตรวจซับ: task cards สำหรับ gap/failed chunk + ลิสต์การ์ดใหญ่ + primary ถัดไป)
- **ทุกแนวโชว์ฟีเจอร์จริงของแอป:** การ์ดซับไทยพร้อม badge OCR/ภาษาหลุด, ปุ่ม split/merge/wand retranslate/delete, gap banner, failed-chunk retry, กริดท่อน 12 ชิ้น (done/active/failed), waveform, style controls, export SRT/VTT/ASS/TXT/hardsub
- **ผู้ใช้ชอบแนว C → ขยายเต็มสาย:** variant-c คลิก stepper ได้ทั้ง 5 ขั้น (เลือกไฟล์+ไฟล์ค้าง / ตั้งค่าการ์ด OCR-คาราโอเกะ / แปลด้วย AI กริดใหญ่รายท่อนมี cue count กับ 429 + ETA ปรับตัว / ตรวจซับ / ส่งออก 4 ฟอร์แมต + hardsub สรุปสไตล์) จับภาพยืนยันทุกขั้นบนจอใหญ่แล้ว
- **การตัดสินใจสุดท้ายของผู้ใช้ (ส่งภาพมายืนยันรูปแบบ): "เอาแบบนี้อะ"** = โครงหน้า 4 ของ C เป็นหลัก + แถบปุ่มกระจกของ A (ภาษา/OCR/คาราโอเกะ/แปล/Export/ย้อน/ทำซ้ำ/คีย์ลัด) → รีไรท์ `variant-d.html` ให้ตรงภาพ (ผืนภาพลอยของ D รอบก่อนเลิกใช้) จับภาพยืนยัน 1440×900 + 390×844 แล้ว — ผู้ใช้ยังไม่ยืนยัน Feature build (หยุดการสร้างไว้ก่อนหน้าแล้ว)
- **บั๊กที่ภาพจับจับได้แล้วแก้:** A caption โดน banner บัง + rail ชน topbar (เลื่อน banners ขึ้น, rail top 52px); A/B มือถือ toolbar ชนกัน → wrap + ซ่อน file; B มือถือล้นแนวนอน → wrap toolbar/status + mobile-tabs; B inspector มี scrollbar แนวนอน → overflow-x hidden; C ภาพดำครั้งแรกคือจับก่อน iframe เรนเดอร์ทัน (ยืนยันด้วยการเปิดตรง ว่าไม่ใช่บั๊ก); Playwright click บนสวิตเชอร์ติด actionability หลัง goto 2 ครั้ง แก้ด้วย CUA keypress 1/2/3 ตรงตามบทเรียนรอบมังงะ
- **หลักฐาน:** ภาพจับจริง 6 ภาพ (1440×900 + 390×844 × 3 แนว) ผ่าน browser-use IAB; เซิร์ฟเวอร์จิ๋ว port 8147 รันอยู่ (ตายพร้อม session) — เปิดเองได้ด้วย `npx serve scratch/ui-redesign-video-2026-11-12` หรือดับเบิลคลิก index.html
- **ค้างให้ผู้ใช้:** ยืนยันแนว D (A×C หน้าเดียว) เพื่อเข้า Feature playbook สร้างของจริงบนหน้าตรวจซับ; ไฟล์ต้นแบบ uncommitted อยู่ใน scratch/ ตัดสินใจ commit เองตามจังหวะ

## แก้ deploy Vercel พัง: maxDuration 600 เกินเพดาน Hobby (poteto-mode, bug-fix) — 2026-11-12

### Status: แก้แล้ว deploy กลับมา success (ยืนยันจาก GitHub deployment statuses จริง) — commit 9ab769b push แล้ว

- **อาการ (ภาพจากผู้ใช้):** "All checks have failed — Vercel Deployment has failed" บน 86a09a1; log ของผู้ใช้ระบุ "Builder returned invalid maxDuration value for Serverless Function api/video-translate ... between 1 and 300 for plan hobby"
- **Root cause:** commit 3d76e56 ตั้ง `maxDuration = 600` ใน api/video-translate นานกว่าเพดาน Hobby (300s) และ commit นั้นเพิ่งถูก deploy จริงครั้งแรกเมื่อผม push d0a989d+86a09a1 เลยพังตอน builder
- **แก้:** 600 → 300 พร้อมคอมเมนต์เพดาน; grep ยืนยัน route อื่นเป็น 300 หมด; ข้อจำกัด runtime: OCR วิดีโอเต็มแบบ fallback บน Vercel จะโดนตัดที่ 300s — ใช้ทาง chunked แทน หรืออัปเกรดแพลน
- **หลักฐาน:** gate 25 ไฟล์ผ่าน → push `9ab769b` → `gh api deployments/<id>/statuses` ของ SHA นั้นคืน "success | Deployment has completed" (เห็นของจริงบน surface)

## รีวิวแพตช์ textless-pair-matcher (E:\VDOHEN\superk-textless-pair-matcher.patch) — 2026-11-12

### Status: รีวิวจบ พบบั๊กที่ตัดสินฟังก์ชัน 2 จุด + ไม่มีสายเรียก ไม่ได้ apply — tree กลับสถานะเดิมเป๊ะ

- **สิ่งที่แพตช์ทำ:** จับคู่หน้ามีข้อความกับหน้า textless ที่อัปโหลดติดกัน (7 ไฟล์ +568): endpoint `/v1/detect/textless-pair` (similarity 64×64 gray MAD+NCC ≥0.72 + aspect diff ≤4% + ฝั่งหนึ่งมี text blocks อีกฝั่ง 0) + `lib/cleaning/textlessMatcher.ts` สแกนคู่ (i, i+1) fail-open + hook เพิ่ม register/clear textless clean result + เทสต์ 2 ชุด
- **F1 endpoint ตายทันที (พิสูจน์แล้ว):** `ocr-service/app/api.py` ใช้ `jobs._pipeline_instance or jobs.pipeline_factory()` แต่ไม่มี import `jobs` และ `_pipeline_instance` เป็น instance attr ของ JobStore → TestClient POST จริงได้ HTTP 500 `NameError: name 'jobs' is not defined` ทุกครั้ง; ที่ถูกคือ `store._pipeline()` ตาม api.py:437; อันตรายกว่าคือ client fail-open กลืน 500 เงียบ → ฟีเจอร์ตายโดยไม่มีใครเห็น
- **F2 registerTextlessCleanResult ผิด spec type (พิสูจน์แล้ว):** tsc TS2353 `status` + `stage` (ไม่มีใน PageCleaningResult) และขาด required 6 field: sourceHash, cleanAsset, maskAsset, reviewMaskAsset, protectedMaskAsset, timingsMs (TS2740)
- **F3 ไม่มีสายเรียก:** ก่อนแพตช์ grep textless ใน repo ว่างเปล่า และแพตช์ไม่ wire caller (ไม่มีใครเรียก detectAndPairTextlessPages / register / clear) → ทั้งหมด dead code จนมี patch ถัดไป
- **ผลทดสอบ:** git apply --check ผ่าน; vitest 2/2 ผ่าน; pytest 3/3 ผ่าน (เทสต์ครอบเฉพาะ pure module — endpoint พังหนี CI); สิ่งที่ผ่านจริง: client parse ระวัง, proxy catch-all /v1/ รองรับเส้นทางใหม่, fail-open ดี (ยกเว้น abort กลืนแล้วหน้าท้ายเล่มหายจาก filteredPages — จุดระวังตอน wire)
- **ข้อเก็บย่อย:** register ทับโดยไม่ revoke blob เก่า (leak), เกณฑ์ 0.72/4% ยังไม่พิสูจน์บนคู่จริง, scan sequential N-1 คู่อัปโหลดเต็มขนาด (ช้าเล่มใหญ่), jobId Date.now() ชน same-ms ได้
- **ค้างให้ผู้ใช้:** อย่า apply ตามดิบ — แก้ F1 (บรรทัดเดียวเป็น store._pipeline()) + F2 (ลบ 2 field ใส่ 6 field ต้องดู consumer ของ cleanAsset/maskAsset ก่อน) และตัดสินใจ F3 (ให้ผมทำ patch สายเรียกหรือขอจากผู้โปรดิวซ์); tree revert แล้วเหลือแค่ของค้างเดิมของผู้ใช้ (DESIGN.md, notes, public/demo)

## ต่อ video-translator-app รอบ 3: truncation flag + repair เคารพ OCR + เลือกฟอนต์ hardsub (poteto-mode) — 2026-11-12

### Status: gate เขียว 25 ไฟล์ + next build ผ่าน — commit แล้ว 86a09a1 + push แล้ว (12 พ.ย.)

- **Truncation flag เดินสายครบ:** `processVideoSubtitlesFromStream` คืน `{ subtitles, truncated }` (MAX_TOKENS บน response ที่ถูกยอมรับ รวมกิ่ง timing-guard retry) → route chunk + route เต็ม relay → `ChunkResult.truncated` → toast สำเร็จแนบจำนวนท่อนที่โดนตัด + ชี้ปุ่มซ่อมช่วงที่ขาด; NDJSON path แจ้งผ่าน progress event อยู่แล้ว; script สองตัวใน scripts/ ที่ยังคาย SubtitleItem[] แก้ให้ destructure ใหม่ (typecheck จับให้เอง)
- **สวิตช์ OCR เรียงใหม่ทุกทาง:** gap repair (`handleFillGaps`) กับ auto-heal สแกนเฟรมเฉพาะเมื่อ includeOnScreenText เป็นจริง (เดิม `|| isVideo` ทำให้ทุกวิดีโอสแกนเสมอ) ป้ายปุ่มปรับตามโหมด อีก writer เปลี่ยน OCR default เป็น ON แล้ว พฤติกรรมเริ่มต้นจึงเหมือนเดิม ปิดสวิตช์จึงลดต้นทุนจริง
- **เลือกฟอนต์ hardsub:** registry ใหม่ `fontRegistry.ts` สแกน public/fonts (ชื่อ family จากไฟล์ เลือกไฟล์ -Regular, Itim อยู่หน้าแรก) + GET `/api/fonts`; `buildAss` ใช้ `style.fontName` (เดิมตรึง Itim ใน template); route burn ตรวจฟอนต์กับ registry ถ้าไม่มีจริง fallback Itim; ExportModal + พาเนลพรีวิวใน VideoPlayer มี Font select; page ยิง @font-face ให้พรีวิวตรงกับ burn; บันทึกใน subStyle ต่อ localStorage; ปัจจุบัน public/fonts มี Itim เดียว — เพิ่มฟอนต์ด้วยการทิ้ง .ttf ลงโฟลเดอร์นั้น
- **หลักฐาน:** npm run gate 25 ไฟล์ผ่าน (subtitleStyle.test รอบ round-trip เพิ่ม fontName) + next build ผ่าน
- **commit+push แล้ว (12 พ.ย.):** `86a09a1` รวมงานรอบ decode-cache กับรอบนี้เป็น commit เดียว (21 ไฟล์ +424/-69) push ถึง origin/main แล้ว; รายละเอียด: F:\Projects\video-translator-app\docs\AI-WORKING-NOTES.md

## ทำต้นแบบ B (Split Studio) ใน superk-ui-redesign-proto ตามคำขอ "แบบ b ละ" (poteto-mode, playbook Prototype) — 2026-11-12

### Status: B ใช้งานได้ ตรวจภาพจริง + interaction ผ่าน — สวิตเชอร์กลับมาครบ A/B/C; input จริง (CUA/locator) ค้างบนแท็บพื้นหลัง IAB เป็นคิวร์ก harness ไม่ใช่ต้นแบบ

- **ที่มา:** ผู้ใช้ตอบ "แบบ b ละ" ต่อจากรอบ rewire — variant-b.html ไม่เคยมีบนดิสก์ จึงสร้างใหม่ตามคอนเซ็ปต์ที่จดใน DESC เดิม "โต๊ะทำงานสามส่วน เห็นสถานะทุกหน้าและทุกเครื่องมือพร้อมกัน"
- **ดีไซน์ B:** ซ้าย = ลิสต์ 40 หน้า (แถวละสถานะ done/warn/none, รูปจริงเฉพาะ 11-14, หน้าอื่นเป็น tile เทา) กลาง = เวที + แถบเครื่องมือจอด (← → ซูม 5 ระดับ ลากไฟล์วาง) ขวา = ทุกเครื่องมือเห็นพร้อมกัน (แปล/จัดหน้า/ส่งออก/สถานะระบบ) + แถบสถานะล่างแบบลำดับขั้น — ข้อมูลหลักเป็นอาร์เรย์ PAGES ชุดเดียว ลิสต์/แคนวาส/หัวบาร์ดึงจากมันทั้งหมด (Model the Domain)
- **บั๊กที่จับได้จากภาพจับแล้วแก้:** สวิตช์ toggle เหลือจุดขาวลอยชนขอบ (span.toggle เป็น inline อยู่ใน span.v ทำให้ width ไม่ทำงาน — แก้ด้วย .v{display:flex}) และเลข 12/40 จาก .progress .bar::after ลอยทับพาเนลขวา (ลบ rule ทิ้ง เพราะแถบสถานะล่างมีข้อมูลเดียวกันอยู่แล้ว)
- **หลักฐาน:** ภาพจับ 1440×900 เห็นครบทั้งสามส่วน + สวิตช์เป็นแคปซูลถูกต้อง; interaction ผ่าน synthetic events: click แถวหน้า 12 → หัวบาร์ 12/40 + แคนวาส demo/2.webp + จุดไฮไลต์ย้าย, ArrowRight → 13 (4.webp) → 14 (5.webp) → 15 = สถานะว่าง "ยังไม่มีไฟล์หน้านี้ในต้นแบบ" (อ่าน DOM ยืนยันทุกจุด) — CUA click/keypress และ locator click timeout บนแท็บพื้นหลังของ IAB (เคยเวิร์กตอนแท็บ foreground ในแนว A/C) เป็นข้อจำกัดการส่งอินพุตของ harness; สวิตเชอร์จับภาพยืนยันปุ่ม B + คีย์ 1/2/3 กลับมาครบ
- **ค้างให้ผู้ใช้:** เทียบ A/B/C บนหน้าจริงแล้วเลือกแนว → Feature build สร้างของจริง; ไฟล์อยู่นอก repo ไม่เกี่ยว commit

## Rewire ต้นแบบ UI ใหม่ใช้รูปชุดใหม่ F:\Projects\superk-ui-redesign-proto + เจอ writer คู่ขนาน (poteto-mode, playbook Prototype) — 2026-11-12

### Status: ต้นแบบ A + C ใช้รูป 4 หน้าใหม่ครบ ตรวจภาพจริง + ขับ interaction ผ่านทั้งสองต้นแบบ — ชนกับอีกแชตที่แก้ไฟล์เดียวกัน จัดรวมแล้ว, ไม่แตะ repo manga-translator

- **ที่มา:** ผู้ใช้ส่ง path `F:\Projects\superk-ui-redesign-proto` (ต่อจากแชต ca3c6f63 ข้อความ "ไปเปลี่ยนรูปก่อนอ่าน") — demo/ ถูกเปลี่ยนเป็น webp 4 หน้าของผู้ใช้ (1,2,4,5.webp 1280×1811, ลบ 3.webp ทิ้ง) แต่ต้นแบบ A/C ยังอ้าง demo/3.webp เป็นหน้าปัจจุบัน
- **ที่แก้ (แชตนี้):** A: หน้าปัจจุบัน→4.webp, แถบธัมบ์เหลือ 4 หน้า (11-14) cur+warn ที่ 13; C: PAGES 4 หน้า ปีกซ้ายขวา 2/5.webp; index: ตัดปุ่ม B และคีย์ 2 (variant-b.html ไม่มีบนดิสก์); ลบบับเบิลไทยปลอมที่วาดทับทั้งสองต้นแบบ เพราะหน้าจริงมีข้อความไทยในบับเบิลอยู่แล้ว (Laziness Protocol: ลบแทนจัดวางใหม่)
- **writer คู่ขนาน:** ระหว่างตรวจ พบ variant-a.html ถูกเขียนนอกแชตนี้ (mtime 00:11:30/00:11:55/00:12:04 ไม่เรียงตามลำดับแก้ของแชตนี้; เนื้อหาบนจอตอนจับภาพไม่ตรงดิสก์ช่วงเดียวกัน) — อีกฝั่งเพิ่ม JS คลิกธัมบ์เปลี่ยนหน้า + ลากรูปวางบนเวที + หัวบาร์ "11/40 แปลแล้ว 11 รอตรวจ 1" สภาพไฟล์ปนกันไม่สม่ำเสมอ (หัวบาร์ 11 แต่ธัมบ์ไฮไลต์ 13); น่าจะเป็นแชต ca3c6f63 ที่ยังเดิน playbook (อัปเดต DB ล่าสุด 00:03) — หยุดแก้ทันทีตาม Separate Before Serializing Shared State ถามผู้ใช้ (AskUserQuestion) ไม่มีคำตอบ จึงรับต่อเอง: เก็บ JS ใหม่ของอีกฝั่งทั้งหมด แก้หัวบาร์เป็น 13/12/2 ให้ตรงธัมบ์ไฮไลต์ (จุดเดียว) หลังยืนยันไฟล์เงียบ 15 นาที
- **หลักฐาน (IAB 1440×900):** A เริ่มต้น 13/40 แคนวาส 4.webp; คลิกธัมบ์ 14 → แคนวาส demo/5.webp + หัวบาร์ "หน้า 14/40" (อ่าน DOM ยืนยัน); C: กลาง 4.webp ปีก 2/5.webp จุดไฟหน้า 13; ArrowRight → กลาง 5.webp ปีกซ้าย 4.webp ปีกขวาซ่อน (DOM), Tab → ชั้นคำสั่งครบ 11 คำสั่ง; สวิตเชอร์เหลือ A/C + คีย์ 1/3 — server.mjs เดิมยังรันที่ http://127.0.0.1:4173 (PID 28572)
- **ข้อจำกัดรู้ตัว:** ต้นแบบ throwaway ไม่มี state จริง; ถ้าแชตเดิมกลับมาเขียนอีกรอบจะชนกันอีก (ผู้ใช้ควร stop แชตเดิมถ้าไม่ใช้); ภาพ 1.webp เป็น pinup เซ็นเซอร์ คงไว้เฉพาะแถบธัมบ์ ไม่ยกเป็นหน้าปัจจุบัน; ในแชตนี้ goto ภายในแท็บเดิมเงียบไป 1 ครั้ง (แก้ด้วยแท็บใหม่) และ Playwright click ติด actionability 2 ครั้ง (แก้ด้วย CUA พิกัด)
- **ค้างให้ผู้ใช้:** เลือกแนว A หรือ C (หรือขอ B คืน) → แนวที่เลือกเข้า Feature build สร้างของจริง; ไฟล์อยู่นอก repo ไม่เกี่ยว commit

## ต่อ video-translator-app: memoize decode + abort gap repair + ปุ่มแปลใหม่รายบรรทัด (poteto-mode) — 2026-11-12

### Status: gate เขียว 25 ไฟล์ + next build ผ่าน — commit แล้วใน 86a09a1 (push แล้ว)

- **ต่อคิวที่ defer ไว้ 3 ข้อ:** (1) cache AudioBuffer ต่อ File ใน `audioExtractor.ts` (WeakMap, cap 2h ≈ 460MB 16kHz mono) — เดิม gap repair/auto-heal ทุกจุดถอดรหัสไฟล์ทั้งก้อนใหม่ งาน auto-heal 4 จุดบนไฟล์ 1GB คือถอดรหัส 4 รอบ ตอนนี้ decode ครั้งเดียวใช้ร่วมทั้ง translation run และทุก repair; (2) AbortController ให้ gap-repair fetch + abort ตอน unmount — ปิดหน้าไม่ทิ้งคำขอค้าง 5 นาที และผลที่เสร็จก่อน abort ยังถูก merge (งานที่จ่าย token ไปแล้วไม่หาย); (3) ปุ่มใหม่ในการ์ด "ให้ AI แปลคิวนี้ใหม่" (Wand2) — ส่งคิวเป้าหมาย ±2 เป็นบริบทเข้า `/api/translate-srt` เดิม (ตอบกลับคง id) แล้ว apply เฉพาะคิวเป้าหมาย ไม่แตะ server, karaoke words ถูก drop เพราะข้อความเปลี่ยน
- **integrate กับ writer คู่ขนานอีกครั้ง:** SubtitleEditor ถูกยกระดับเป็น `handleFillGaps` ซ่อมหลายจุดขนาน (allSettled, concurrency 3, ปุ่ม "ซ่อมทุกจุดพร้อมกัน") ระหว่างที่ทำงาน จึงใส่ abort ที่ระบบใหม่นั้นตรง ๆ และลบ `extractAudioFromVideo` ที่ไม่มีผู้เรียกเหลือ (grep ยืนยัน)
- **หลักฐาน:** npm run gate 25 ไฟล์ผ่าน (เพิ่ม `audioExtractor.test.ts` 3 เคส: decode ครั้งเดียวต่อ File, แยก key ต่อ File, ข้าม cache เมื่อเกิน cap) + next build ผ่าน; ปุ่ม retranslate ยังไม่มีเทสต์ component เพราะ repo ไม่มี DOM harness (ยึด pattern เดิม lib-only) ให้พิสูจน์บน UI จริง
- **commit แล้ว:** รวมอยู่ใน `86a09a1` (push แล้ว); รายละเอียด: F:\Projects\video-translator-app\docs\AI-WORKING-NOTES.md

## ทำ video-translator-app: OCR แบบท่อน + ปุ่มแปลซ้ำท่อนค้าง + ETA ปรับตัว + อัปเกรดตัวแก้/export (poteto-mode) — 2026-11-11

### Status: ครบ 4 เฟส + แก้ตามรีวิวอิสระ, gate เขียว 24 ไฟล์ 73 เทสต์ + next build ผ่าน — commit แล้ว d0a989d, รอผู้ใช้พิสูจน์ OCR บนคลิปจริง

- **โจทย์:** ผู้ใช้ขอ "เริ่มตามลำดับ" จากลิสต์ 11 ข้อที่ตรวจพบจากการอ่านโค้ดหลักราว 4,500 บรรทัด 14 ไฟล์ของ video-translator-app
- **Phase A (OCR ท่อน):** ลบกิ่งอัปโหลดวิดีโอเต็มที่พังแล้วเริ่มใหม่ทั้งรอบ เปลี่ยนเป็นแนบ frames ต่อ chunk ผ่าน `prepareChunk` (24 เฟรม/ท่อน 150s) ทุก chunk เป็น WAV จึงต่อ duration anchor + timing guard ต่อท่อนอัตโนมัติ กิ่งเต็มไฟล์คงไว้เป็น fallback เฉพาะไฟล์ที่เบราว์เซอร์ถอดเสียงไม่ได้ (AC3/DTS MKV) — reviewer ชี้ว่าการลบทิ้งหมดคือ regression
- **Phase B:** เก็บ failed chunks ทำปุ่ม "แปลเฉพาะท่อนที่ค้าง" dedupe ด้วย `isNearBoundaryDuplicate` (เปิด export ใหม่) และคง undo stack ด้วย `preserveHistory` flag ใหม่ใน reducer
- **Phase C:** ETA ปรับตัวจาก wall-clock ต่อท่อนจริง (`onEta`) แก้สูตร dur*0.05+8 ที่ประเมิน 74s เทียบของจริง 240s
- **Phase D:** ปุ่ม merge cue (รวมกับซับถัดไป เตือนถ้ายาว >6s เพราะ export re-split), export .ass/.txt, เฟรม gap repair 1/3s cap 30, pad 1s, toast เตือนโควตา IndexedDB, เตือน MAX_TOKENS, Ctrl+Y
- **เหตุการณ์พิเศษ:** มี writer คู่ขนานเพิ่ม `autoAuditAndHealGaps` ใน page.tsx ระหว่างที่เฟสกำลังเดิน (ไฟล์โต 749→1013 บรรทัด) จึง integrate แทน revert: ใส่ `skipWindows` ให้ auto-heal ข้ามช่วง chunk ที่ล้มเหลว กันแปลซ้ำซ้อนกับปุ่ม retry
- **หลักฐาน:** npm run gate (tsc+eslint+vitest) 24 files 73 tests ผ่าน, npx next build ผ่านทุก route, poteto-agent รีวิวอิสระ (รัน gate เองด้วย) แล้วผู้คุม triage: แก้ F1-F4+F6+F8; defer F5 (truncation flag: chunk 150s ผลิตราว 6-10k output tokens เทียบเพดาน 65536 จึงหายาก), F7 (repair สแกนภาพเสมอตามป้ายปุ่มที่ประกาศไว้แล้ว), decode memoization, abort gap-repair
- **commit แล้ว (12 พ.ย.):** `d0a989d` บน main เป็น checkpoint เดียวรวมงานค้างเดิมของผู้ใช้ + auto-heal ของ writer คู่ขนาน + ฟีเจอร์ session นี้ (22 ไฟล์ +2122/-300); รายละเอียด: F:\Projects\video-translator-app\docs\AI-WORKING-NOTES.md

## UI redesign prototype 3 แนว + switcher (poteto-mode, playbook Prototype) — 2026-11-11

### Status: ต้นแบบใช้งานได้ทั้ง 3 แนว ตรวจด้วยภาพจริงบนเบราว์เซอร์แล้ว — รอผู้ใช้เลือกแนวเพื่อส่งเข้า Feature build

- **ที่มา:** ผู้ใช้ขอ "ออกแบบ ui ใหม่ทั้งหมดมาให้ดู" (รอบนี้ใช้หน้า synthetic SFW ที่ `public/demo/page.png` ตามกฎ Demo & Mockup Imagery ที่วางไว้ตอนเช้า — ไม่แตะภาพคลังจริงอีก) ไฟล์ mockup รอบก่อนหายจากดิสก์ จึงสร้างใหม่ทั้งชุดใน `scratch/ui-redesign-2026-11-11/` (อยู่ในรีโป ไม่หายซ้ำ)
- **3 แนวทาง:** A ผืนภาพเต็มจอ (canvas immersion — คอนโทรลลอย จอสะอาด), B คอนโซลมืออาชีพ (statusbar+tool rail+inspector+filmstrip ครบ), C ไกด์ขั้นตอน (stepper 5 ขั้น + ปุ่มใหญ่ชี้ทาง) — ทั้งหมด HTML เดี่ยวไม่มี dependency ใช้ภาพ demo + บับเบิลไทยทับบับเบิลญี่ปุ่นจริงตามพิกัด
- **การแบ่งงาน:** ปล่อย 3 poteto-agent → ลิมิตคอนเคอเรนซีตัด B, C (รอบก่อนตัด A) → ผมเขียน B+C เอง, A ให้ delegate เขียน (รายงานจบแล้ว: ตรวจ interaction เองด้วย DOM+screenshot — คลิกบับเบิลเปิด editor, บันทึกเปลี่ยนข้อความจริง, Esc ปิด, dock ยุบ/กาง, batch กาง/ปิด — และเจอ-แก้บั๊ก overflow ชนิดเดียวกับที่ผมเจอใน B/C)
- **หลักฐาน (ภาพจริง 1440×900 + 1280×720):** B ครบทุกโซน + ไม่พังที่ 720p; C ครบ stepper/ปุ่มใหญ่/การ์ดความคืบหน้า; A คอนเซ็ปต์ชัด (dock ลอย, pill โควตา, กำลังแปล); switcher กดเลข 1-3 สลับ iframe จริง (จับภาพหลังกด 2); baseline :3001 = หน้าว่างกล่องลากไฟล์ ตรงโน้ตรอบก่อน
- **บั๊กที่เจอระหว่างทำ:** pagewrap ใน grid auto-row ทำ height:100% ไม่ resolve รูปเลยล้นจอ → แก้เป็น flex centering + object-fit:contain (แก้ใน B, C)
- **วิธีดู:** เซิร์ฟเวอร์จิ๋วที่ http://127.0.0.1:8123/ (switcher รวม) หรือเปิดไฟล์ตรง scratch/ui-redesign-2026-11-11/{index,a,b,c}/index.html
- **ข้อจำกัดรู้ตัว:** ต้นแบบทิ้งได้ตาม playbook — ไม่มี responsive จริง ไม่มี state จริง; ข้อความไทยในบับเบิลแคบของ A ถูกตัดเป็นบรรทัดสั้นซ้อน (ข้อความแนวนอนในกล่องแคบ ไม่ใช่ typesetting แนวตั้งจริง) เป็นคำถามเปิดตอน Feature; ข้อมูลใน A (โควตา 128/200, knight_ch04_*.png) แต่งขึ้น
- **เก็บกวาด:** delegate เปิด static server ซ้ำที่ :8931 ค้าง → ปิดแล้ว (kill PID ยืนยัน listener หาย) เหลือ :8123 ตัวเดียว; จับภาพแนว A ไฟล์สุดท้ายบน :8123 ยืนยันหน้าเต็มพอดีจอ (ไฟล์ดีกว่าตอนจับกลางคัน)
- **ค้างให้ผู้ใช้:** เลือกแนว A/B/C → แนวที่เลือกเข้า Feature playbook สร้างของจริง; ไฟล์ใน scratch/ + ไม่มีอะไรแตะ production ให้ commit เองตามจังหวะ

## สืบสาย "ทำไมยังเลือกภาพผิดกฎใน mockup UI" + วางกฎภาพสาธิต (poteto-mode) — 2026-11-11

### Status: ตอบสาเหตุแล้ว + เขียนกฎลง DESIGN.md (uncommitted) + หน้า synthetic อยู่ที่ public/demo/page.png แล้ว

- **ที่มา:** ผู้ใช้ถามต่อจาก session ออกแบบ UI ใหม่ (`f53b0831`) ว่า "ทำไมยังไปเลือกภาพที่ผิดกฏอยู่ละ" → สืบสายแล้วเจอว่า mockup หยิบหน้าจาก `public/translated_finish_firefly/` (เล่ม doujinshi 18+ 40 หน้า 1280×1811 หน้า 1 เป็น pinup ชุดกระต่าย ไม่มีบับเบิล — เปิดดูภาพจริงด้วย PIL แล้ว)
- **Root cause:** session ก่อนต้องการ "หน้ามังงะจริง" มาใส่ mockup จึงหยิบไฟล์แรกที่เจอใน public/ โดยไม่มีขั้นตอนเช็กเนื้อหา เพราะกฎเรื่องภาพสาธิตไม่เคยถูกเขียนไว้ที่ใด (ค้น DESIGN.md/PRODUCT.md/CONTEXT.md/memories ไม่มี — searched) จึงเกิดซ้ำได้ทุก session
- **แก้ที่โครงสร้าง:** เพิ่มหัวข้อ "Demo & Mockup Imagery" ใน `DESIGN.md` — mockup/ภาพลงโน้ต/PR ใช้เฉพาะ `public/demo/page.*` ที่ผู้ใช้อนุมัติ หรือ synthetic ที่สร้างเอง ห้ามยึดคลังจริง; บันทึกความจำ `mockup-demo-image-policy.md` (feedback) แล้ว
- **รอบต่อ (ผู้ใช้ตอบ "โอเค" = ไปตามค่าเริ่ม):** สร้างหน้า synthetic เสร็จ — `public/demo/page.png` 1280×1811 4 แผง บับเบิลญี่ปุ่นแนวตั้ง 5 จุด (2+1 บับเบิล + โน้ตบท + SFX) SFW ทั้งหมด; generator อยู่ `scratch/make_demo_page.py` (แก้รอบ 2: panel fill ทับศิลป์ + บับเบิลล้นกรอบ — วาดศิลป์ใน sub-canvas ต่อแผงแล้ว paste + คำนวณบับเบิลให้พอดีกรอบ) ตรวจด้วยสายตาบน thumbnail แล้ว
- **หลักฐาน:** ตรวจด้วยสายตาบนภาพ thumbnail (scratch/firefly_peek/) + log session `f53b0831` ระบุโฟลเดอร์และขนาดภาพตรงกัน; ไฟล์ mockup 3 แนวจาก session ก่อนหายจากดิสก์แล้ว (ค้น repo + Temp ไม่เจอ) จะทำงาน UI ต่อต้องสร้างใหม่ด้วยภาพที่อนุมัติ
- **ค้างให้ผู้ใช้:** ถ้าจะเปลี่ยนเป็นหน้าจริง วางที่ `public/demo/page.jpg` แล้วลบ page.png ทิ้ง; DESIGN.md + ไฟล์ใหม่ยังไม่ commit ให้ผู้ใช้เลือกจังหวะเอง

## Screentone fast-path 3 เฟส ตามพิมพ์เขียววิศวกรรมย้อนกลับ (poteto-mode, gate ตัวเลขทุกเฟส) — 2026-11-11

### Status: ครบ 3 เฟส CI เขียว (98a2d12 + 7a992dd + 3d001fd, run 42866258198) — รอผู้ใช้พิสูจน์หน้าจริง

- **ที่มา:** ผู้ใช้ส่งพิมพ์เขียว (Downloads/พิมพ์เขียววิศวกรรมย้อนกลับ_ระบบฟื้นฟูเม็ดสกรีนโทน...md) ให้รีวิว → รีวิวแล้วเสนอทำเป็น 3 เฟส gate ด้วยตัวเลขจริง → ผู้ใช้ไล่อนุมัติทีละเฟส
- **Phase 1 detector (98a2d12):** `app/screentone.py` — Hanning+FFT+fftshift+กด DC+พีกคู่สมมาตร; เกณฑ์ σ>60 + prominence>55 (คั่นกลาง noise ceiling 8.14 / halftone floor 379.4); ฟื้น P คลาด ≤0.78% มุม ≤0.26° บน synthetic; ภาพจริง 80 patch (public/comparison) flag 17/35 บน clean_page_38 ด้วยลายเซ็น P=15.06px θ=180° ซ้ำเป๊ะ
- **Phase 2 synthesis (7a992dd):** `app/screentone_synth.py` — คลื่น §3.1 + ค้น phase จากวงแหวน (สิ่งที่พิมพ์เขียวขาด) + density §3.2 + feather §3.3 บนช่อง LAB L; ผลลัพธ์ re-detect ได้ (P คลาด 2.90% มุม 0.50°), phase หาย้อนคลาด 0.25px, seam error เนียนกว่า zero-phase 5.2 เท่า, density delta 0.542 gray
- **Phase 3 wiring (3d001fd):** เกตใน `tier_router.py` กิ่ง TIER_3_NEURAL — region ที่ยืนยันโทนใช้ "screentone_fast" (~7.2ms รวมทุกขั้น เทียบ neural 200-800ms ตาม claim เอกสาร) tier คง label เดิม, ไม่แตะ enum/route, mask ชิดขอบ (ring ว่าง) ตกกลับ Tier 3 เดิม; fixture เทสต์เดิม 2 ตัวที่ใช้ grid period-4/3 ถูก detector จับตามสัญญา จึงแก้ fixture เป็น noise ไม่มีคาบ (ยึดเจตนาเดิมของเทสต์)
- **หลักฐาน:** suite เต็ม ocr-service 301 passed + ruff สะอาด + CI เขียวทั้งสอง job; ทุกเฟส delegate ให้ poteto-agent แล้วผู้คุมรีวิว+รันยืนยันเอง
- **ข้อจำกัดรู้ตัว:** 1) seam step 56.61/60 ตัวจำกัดคือ bin quantization ของ FFT — ถ้าหน้าจริงเห็นรอยต่อ ให้เพิ่ม phase_search_steps หรือ refine มุม sub-bin 2) DC radius ตามเอกสารมองไม่เห็นโทนหยาบ P≳16px (ภาพจริงเจอ P=15.06 ใกล้ขอบ) 3) ยังไม่ได้พิสูจน์บนหน้าจริงทั้งเล่ม — rebuild ผ่าน launcher แล้วทดสอบรอบคลีนจริงคือขั้นยืนยันสุดท้าย 4) เอกสารอ้าง latency neural 200-800ms กับ fast 18-45ms เป็นตัวเลขผู้เขียนเอกสาร ยังไม่ได้วัดในระบบจริง (วัดได้เฉพาะ synth ~6.7ms บน fixture 100²)

---

## แก้ระบบ mask เสนอลบ SFX/โน้ตดนตรี (ภาพ #1 #4 #10 ของผู้ใช้) — 2026-11-10

### Status: แก้แล้ว CI เขียว (f46d50e + ece4dda, run 42664955088) — รอพิสูจน์หน้าจริงจากผู้ใช้

- **อาการ:** MaskEditor เสนอ mask แดงทับโน้ตดนตรีในบับเบิล (#1) และตัว SFX บนพื้นหลัง/สกรีนโทน (#4 #10) — ต่อเนื่องกับงานค้าง solid-artwork ใน notes
- **Root cause (สืบสายด้วย Explore agent):** 1) `text_eligibility.py` ตรวจ SFX **หลัง** สาย caption (rectangular/uniform backing) ทำให้ SFX บนการ์ดสี่เหลี่ยม/แผงสกรีนโทนถูกจัด NARRATION → CLEAN 2) mask head เก็บหมึกทึบใน region DIALOGUE ทั้งหมด รวมสัญลักษณ์ (โน้ต) — ไม่มีชั้นแยกศิลป์ทึบเลย (textRole "sfx" มีใน types แต่ไม่มีใครใช้; sfxPolicy.ts อ่านเฉพาะสายแปล)
- **Fix 1 — จัดลำดับ SFX (f46d50e):** เช็ค SFX ก่อนสาย caption เมื่อ `rectangular_backing < SFX_RECTANGLE_CEILING (0.85)`; การ์ดแน่น ≥ 0.85 ยังชนะเป็น NARRATION ตามเดิม (ทดสอบ enclosed_backing คุมไว้) label SFX คงเกณฑ์เดิม (≥0.90 + enclosure <0.5) เพราะ textRole "sfx" ถูกใช้กันข้อความออกจาก scope การแปล — ติดป้ายรวดเร็วเกินจะเสียการแปลของข้อความจริงบนเสื้อผ้า (ทริปนี้เจอจากทบทวนข้ามระบบ ย้อนการเปลี่ยน label ของตัวเองใน ece4dda)
- **Fix 2 — แยกสัญลักษณ์ทึบ (f46d50e):** โมดูลใหม่ `ocr-service/app/solid_symbols.py` peel ก้อนทึบ (area ≥120, ฝั่งสั้น ≥12px, fill ≥0.72, รูว่าง ≤2%, และ **ไม่เกินครึ่งของหมึกทั้ง region**) ออกจาก mask ของ region CLEAN ไปไว้ใน protected — ไม่ถูก inpaint ทุกโหมด รวม all-text; pixel จาก rescue (`rescued_mask` เพิ่มใน RefinedMask) ถูกยกเว้นเสมอ กันท่อ rescue โดน peel กิน
- **หลักฐาน:** เทสต์ใหม่ 8 ตัว (solid_symbols) + 3 ตัว (eligibility) ทำแดงก่อนแก้; suite เต็ม ocr-service 275 passed + ruff สะอาด; CI ทั้งสอง job เขียว
- **ข้อจำกัดตรง ๆ:** ยังไม่ได้พิสูจน์บนหน้าจริงของผู้ใช้ (เข้าถึงภาพเล่มจริงไม่ได้) — โน้ตที่ใหญ่เกินครึ่งของหมึก region จะยังหลุด (หายเป็น "ไม่จับ" ไม่ใช่ "จับเกิน") ให้ผู้ใช้ทดสอบรอบคลีนจริงแล้วรายงานกลับ; งานค้าง client-side solid-artwork triage (แก้ fixture 5 จุดก่อน) ยังรอตามแผนเดิมในไฟล์นี้

---

## Fix CI แดง: เบนช์มาร์กวัดเวลาไม่นิ่งบน runner (CI ตายมาตั้งแต่ 6 พ.ย.) — 2026-11-09

### Status: แก้แล้ว CI เขียว (run 42655914303 ผ่านทั้งสอง job)

- **อาการ (ผู้ใช้แจ้งภาพ):** CI / Frontend (tsc + eslint + vitest) Failing — `gh run view --log-failed` เจอจุดเดียว: `tests/unit/workspacePerformanceAndRepair.test.ts:104` assert `optimizedMs < legacyMs / 10` วัดเวลาจริงบน runner ปลอดภัย → ครั้งนี้ได้ 9.2× (289ms vs 2672ms) พังขอบ อีก 2,154 เทสต์ + tsc + eslint ผ่านหมด
- **Root cause:** assertion วัด wall-clock ratio บนเครื่องแชร์ เจตนาของเทสต์ ("ตัด JSON.stringify 42MB ทิ้ง") พิสูจน์ด้วยขนาด payload อยู่แล้ว (42MB → 8KB) เส้นเวลาจึงเป็นเกตที่แกว่งไม่เพิ่มความมั่นใจ
- **Fix (commit `5556264`):** ตัด assertion เวลา ใส่ spy นับ `JSON.stringify` payload-scale (>10k chars) ระหว่างรอบ optimized ต้องได้ 0 ครั้ง — deterministic ทุกเครื่อง เวลาเก็บไว้เป็น log เพื่อคนอ่านเท่านั้น; เทสต์เบนช์มาร์กตัวอื่นในไฟล์ (exportImageBlob) ตรวจ correctness อย่างเดียวอยู่แล้วไม่มีเกตเวลา
- **หลักฐาน:** เทสต์ไฟล์นี้ผ่านซ้ำ 3 รอบ tsc/eslint 0 error push แล้ว CI run 42655914303 เขียว (Frontend 4m58s, Backend 54s) — เป็นการยืนยันบน surface จริง (CI) โดยตรง
- **หมายเหตุรอแก้ (ไม่ด่วน):** annotation เตือน actions/checkout@v4 กับ setup-python@v5 ถูกบังคับรันบน Node 24 เพราะ Node 20 deprecated — อัปเกรด action เวอร์ชันใหม่วันหลัง

---

## ตรวจงาน commit 1f556e5 (split view + compact handles + mask audit + pronoun matrix) — 2026-11-09

### Status: ตรวจแล้ว ผ่าน 3 ใน 4 ช่องทาง runtime + เทสต์คงที่ครบ

- **ที่มา:** ผู้ใช้ขอตรวจ+ทดสอบงานล่าสุด → commit `1f556e5` (22:46) รวมงานค่ำนี้ทั้งหมด (และห่อ fix ปุ่มลูกศร `lg:left-20` ของ session นี้ไปด้วย)
- **คงที่:** vitest 7 ชุด 202/202 ผ่าน (usePageZoom 266 บรรทัดเทสต์ใหม่, translationOverlay, aiMaskInspector, MaskEditorAllButtons, pageViewer, PageZoomToolbar, WorkspacePage) + `tsc --noEmit` 0 error
- **Runtime A — split-view fit ต่อ pane (ผ่าน):** วัดจริง viewport 1150 ภาพ 365×548 ใน pane 558×548 (fit จำกัดด้วยความสูงพอดี) กลับ single view รีฟิต 376×564 ป้ายซูมตามจริง 46%↔47%
- **Runtime B — compact handle outset (ผ่าน):** บับเบิล 47×36 เลือกแล้ว 4 handle อยู่นอกกล่องทั้งหมด (หมุนซ้าย 11px/บน 35px, ขยายขวา 9px/บน 35px, ย้ายใต้ 14px) Scale↔Width ห่างแนวตั้ง 78px ไม่ทับตัวหนังสือ — ภาพหลักฐานบันทึกใน artifacts
- **Runtime C — ปุ่ม AI ตรวจ/เทียบ Mask:** ตรวจได้ระดับ component (ชุด MaskEditorAllButtons เรนเดอร์ MaskEditor จริง ผ่านครบ) ลองปลอมผลคลีนลง IDB เพื่อกดปุ่มจริงแต่แอปทิ้งข้อมูลเพราะ sourceHash ไม่ตรง fingerprint จริงของภาพ จึงยืนยันบน UI จริงไม่ได้ในรอบนี้
- **หมายเหตุ:** handle ที่วัดได้ 18px (element ที่มี title) ต่างจากบันทึกใน AI-WORKING-NOTES ที่อ้าง 30px — น่าจะวัดคนละชั้น (icon กับปุ่มครอบ) ไม่ใช่ฟังก์ชันพัง; :3000 เป็น build 21:41 ยังไม่มี split-view centering ต้อง rebuild ผ่าน launcher อีกรอบ

---

## Fix ปุ่มเปลี่ยนหน้าทับ rail เครื่องมือตอนจอแคบ (ช่วง lg–xl) — 2026-11-09

### Status: แก้แล้ว พิสูจน์บนเบราว์เซอร์จริง (pageViewer tests 4/4)

- **อาการ (ผู้ใช้แจ้งพร้อมภาพ):** ย่อจอเล็กแล้วปุ่มวงกลมลูกศร "<" ทับกลาง rail เครื่องมือซ้ายจอ ปิดปุ่มกลาง rail
- **Root cause (พิสูจน์ด้วย rect จริง):** ปุ่มหน้าก่อนหน้าใน `PageViewer.tsx` ขยับหนี rail ด้วย `xl:left-20` แต่ `StudioToolbar` (`WorkspaceCanvasHost.tsx:1004`) ใช้ `hidden lg:flex` แสดงตั้งแต่ 1024px → ช่วง 1024–1279px ทั้งสองอยู่ `left-3/sm:left-6` กลางแนวตั้ง z-30 เท่ากัน วัดจริงที่ 1150×800: arrow x28–76 ทับ rail x12–68 (`overlap=true`, ปิดปุ่ม "ค้นหาและแทนที่คำ")
- **Fix:** `xl:left-20` → `lg:left-20` (ขยับหนี rail ตั้งแต่ rail มีอยู่) + อัปเดตเทสต์ `tests/unit/pageViewer.test.tsx` จาก `xl:left-20` เป็น `lg:left-20`
- **หลักฐานหลังแก้:** วัดจริง 3 ขนาด — 900px: rail ซ่อน (parent hidden) arrow x28, 1150px: arrow x96 ห่าง rail 28px, 1280px: arrow x96 ไม่ชน (`overlap=false` ทั้งหมด) บน dev server :3001 (production :3000 ยังเป็น build เก่า ต้อง rebuild ก่อน)
- **ยังไม่ commit:** `PageViewer.tsx` มี in-flight edits ร่วมจาก session อื่นปนอยู่ ให้ผู้ใช้เลือกจังหวะ commit เอง

---

## โครงร่างค้าง: auto-triage "งานศิลป์ทึบ" ใน remnant review — ชน fixture language — 2026-11-06

- **โจทย์:** จุดรีวิวที่เป็นงานศิลป์ชัด ๆ (ก้อนทึบ, เส้นคู่โครงสร้าง, streaks, รูปหัวใจ — ภาพ #7-#10 จากผู้ใช้) ยังถูกโยนเข้าลิสต์ "จุดสงสัย" ให้รีวิวมือ
- **ดีไซน์ที่ลองแล้ว (revert แล้ว — อย่าเริ่มใหม่แบบเดิม):** ใน `backgroundRemnantInspection.ts` เพิ่มผู้เล่น component ของ surviving ink (largest component fill/share) แล้ว triage `fill ≥ 0.6 + share ≥ 0.3 + area ≥ 64` → state human-confirmed-artwork/detail `solid-artwork` — ผล: **เทสต์เดิม 5 ตัวแตก** เพราะ fixture ของชุดทดสอบสร้าง "ข้อความ" เป็น**สี่เหลี่ยมทึบล้วน** (fill 1.0) → เกณฑ์ก้อนทึบจับ fixture "ข้อความ" ของชุดทดสอบเอง
- **แนวทางที่ถูก (session ถัดไป):** (1) อัปเดต fixture 5 จุดให้ text-like จริง (punch holes/counters ให้ fill ~0.3-0.5 ตาม glyph จริง) — แก้ 5 เทสต์: cache-bind, untouched-text, preserved-unresolved, evidence-invalidate (+1) (2) แล้วค่อยใส่ triage เฉพาะสาย preserved/unchanged (ห้ามแตะสาย full/partial-glyph ของ removal region — ของจริงที่คลีนไม่ออกต้องรีวิวเสมอ) (3) persist ผ่าน loop ใน inspectPageRemnants (โครงเดิมที่ revert ไว้: confirm ด้วย rect เมื่อ detail === "solid-artwork")
- **ระหว่างนี้:** ปุ่ม "ยืนยันเป็นลายภาพ" STICKS แล้วหลัง fix respawn (165b0d8/01ab43f) — กดครั้งเดียวต่อจุด ไม่กลับมา

---

## AI Mask assist ยกระดับ: content re-derivation (ทาง A) — 2026-11-06

- **โจทย์ (ผู้ใช้เลือกทาง A):** Local Smart AI เดิม polish เฉพาะวง 8px รอบ mask เดิม — mask ฟ่องจึงฟ่องเดิม (+3,588 px ป้องกันปลายนิ้ว แต่มือ/พื้นหลังยังถูกลบ)
- **แก้ (`160d92e`):** โมดูลใหม่ `lib/cleaning/maskRederive.ts` — `rederiveRegionMaskFromContent` ตั้ง mask ใหม่จากเนื้อหา: **enclosed light region** (บับเบิล/กล่องขาวปิดสนิท) + **dark strokes ในนั้น** + **chroma strokes** (ตัวอักษรมีสี) = text zones; แสงที่แตะขอบ crop = outside paper (unknown — mask เดิมคงอยู่); dark ink ติดกระดาษ (มือ/เส้นขอบ) inherit จากเพื่อนบ้าน 1 รอบ = unmask; MaskEditor รัน re-derive **ก่อน** local audit แล้วโชว์ diff เทียบ mask ของผู้ใช้เอง
- **พิสูจน์:** fixture 3/3 (bubble+lettering คงอยู่, hand-outline unmask, โซน unknown ไม่แตะ — บทเรียน: jsdom ImageData.data ไม่ surface indexed writes → ต้อง build typed array แล้ว wrap ตอนท้าย; และ mutation ผ่าน wrapper ไม่ค้าง) + พิสูจน์บน region-4 จริง (crop 181×245): suggestion เหลือเฉพาะตัวหนังสือทั้งสองก้อน, removed 13,882 px, มือ/เส้นเพดาน/กล้องครบ — ภาพ: scratch/rederive-region4.png
- **การใช้งาน:** ปุ่ม "AI ตรวจ/แก้นีน Mask" เดิมตอนนี้จะ re-derive ก่อน polish (Local Smart AI ยัง polish บน mask ใหม่ที่ถูกต้องแล้ว); ผู้ใช้ปรับ Dilation ขยาย stroke ให้เต็มบับเบิลได้จากสไลเดอร์เดิม; Gemini assist ยังอยู่ครบ
- **เกรดติด:** บับเบิลถูกขอบ crop ตัด = โซน unknown (mask เดิมคงอยู่) — ระวังตอน region rect ตัดกลางบับเบล; ถ้าอยากได้ interior ทั้งบับเบิล ใช้ Dilation slider ขยาย

---

## ปิด respawn hole ทั้ง 4 หลุมที่เหลือ — 2026-11-06

- **หลุม + แก้ (`01ab43f`, ทั้งหมด red→green):** (1) confirmedRects ไม่ persist → เก็บ rect บน confirmation pair เดียว (`{candidateId, revisionKey, rect}`) + `replacePage` re-seed spatial store ตอน restore — reload+reclean ไม่ respawn อีก (2) แก้ bubble list wipe ทั้ง store → `invalidateRevisionsKeepingRects` (การแก้ bubble ไม่เกี่ยวกับการอนุมัติงานศิลป์ตำแหน่ง) (3) unconfirm ทิ้ง id-bound pair ให้ recheck ชุดเดิมชุบชีวิต → `unconfirmRect` รับ confirmation แล้วลบทั้งคู่ (4) กดยืนยันระหว่าง inspect in-flight เงียบ → toast "กำลังตรวจสอบพื้นหลังอยู่..."
- **บั๊กแฝงที่ fix นี้ทำให้เห็น (แก้ด้วย):** `inspectPageRemnants` rebind แก้ `inspection.candidates` ในที่ (object จาก shared cache by reference) → approval ถูกอบใน cache ร่วม → unconfirm ไม่มีทางสำเร็จ + confirmation รั่วข้ามหน้าที่ revision identity เดียวกัน — แก้ด้วยการ rebuild object แทน mutate
- **ข้อจำกัดที่ยังเปิด:** IDB round-trip จริงถูก mock ในเทสต์ (metadata ทั้ง object ถูกเก็บไม่มี whitelist จึงประเมินผ่าน store-level + mocked hook path); fingerprint จริงรันเฉพาะ test-mode
- **ตัวเลข:** cleaning + watchdog + controller suites 435/435, tsc 0 — staged แบบแยก hunk อีกครั้ง (useCleaning.ts มี hunk แปล message ของอีก session ปนอยู่ ไม่รวม)
- **การ deploy:** fix เป็น client bundle — ให้ผู้ใช้ rebuild ผ่าน launcher (รวมกับ fix สะสม: toast, toolbar lg, remnant clean fallback)

---

## Remnant spot "กดแล้วกลับมาอีก" — ตรวจจับและแก้ 2026-11-06

- **อาการ:** ใน RemnantReviewPanel กดปุ่มบน candidate card (จุดเส้นทแยงมุมดำ) แล้วจุดเดิมกลับมาโชว์เหมือนเดิมตลอด (crop ต้นฉบับ/หลังลบ เหมือนกันเป๊ะ)
- **ราก (explorer ยืนยัน + ผม verify ทั้ง 3 จุด):** ปุ่มคลีนจุด → `createInkMaskBlob` → `extractGlyphInk` จัดเส้นบางเป็น artwork (fill < ULTRA_SPARSE_FILL 0.06) ทิ้งหมด → mask ว่าง → service ปฏิเสธ ("authorized mask is empty") → `handleCleanCandidate` **toast สำเร็จทั้งที่ล้มเหลว** → pixel ไม่เปลี่ยน → inspection ครั้งหน้าเจอจุดเดิม → วนไม่รู้จบ (ยืนยันลายภาพไม่เกี่ยว — flow คลีน unconfirm ก่อนเสมอ)
- **แก้ (`165b0d8`):** (1) `createInkMaskBlob` fallback — เมื่อ extraction ว่าง ยกเลิก artwork-rule เฉพาะ caller นี้ (`keepAllComponents`) เพราะเป็นคำตัดสินของผู้ใช้บนจุดที่รีวิวแล้ว (2) ทั้ง clean/restore handler เช็คผล handleRetryRegion แล้ว toast error จริงแทน success ปลอม
- **หลุมอื่นที่ explorer ขุดพบ ยังไม่แก้ (จดไว้ทำรอบหน้า):** rects ของ confirmation ไม่ persist (reload+reclean = respawn ทั้งหน้า), `setPageRemnantTextEvidence` wipe ทั้ง store เมื่อ bubble list เปลี่ยน (id เป็น positional index), unconfirm เหลือ id-bound entry ทำ card กลับเป็นยืนยันเอง, confirm ระหว่าง inspection in-flight เป็น no-op เงียบ ๆ
- **ตัวเลข:** maskUtils 14/14, useWorkspaceController + cleaning 414/414, tsc 0

---

## ปิด residual sweep ใน production ถาวร — ตัวกระดาน "จางครั้งที่สอง" — 2026-11-06

- **อาการต่อ:** หลัง glyph-shape filter (7a5c78b) ผู้ใช้ยังเจอรอยที่มุมกล้องมือถือ + เส้นนิ้ว (ยังโดน 178 px) — component ที่เหลือคือก้อนทึบเล็ก/เส้นโค้งสั้นที่หน้าตาเหมือน glyph จนเกณฑ์รูปร่างแยกไม่ได้
- **ตัดสินใจ:** ตรรกะ "ของเข้มไม่เปลี่ยนแถว ๆ ข้อความ = ข้อความที่พลาด" แยกจากงานศิลป์ manga ไม่เด็ดขาดโดยธรรมชาติ (เส้น → กล้อง → จะมีรอบถัดไป) ขณะที่ recovery แบบ crop + review flow รับชีวิตข้อความพลาดแล้ว → **ปิด sweep ใน production** (`b6af571`: ลบ env จาก service-start.ps1 + run.ps1; โค้ด + เทสต์คงอยู่ เปิดใหม่ได้ผ่าน SUPERK_RESIDUAL_SWEEP=1)
- **บทเรียนการ deploy env:** แก้ service-start.ps1 แล้ว uvicorn เก่ายังจับ flag เดิมสองชั้น — (1) watchdog dot-source ฟังก์ชันไว้ในหน่วยความจำตั้งแต่ตอน spawn (ต้อง restart watchdog ด้วย) (2) launcher ข้าม start ocr เมื่อ port มีเจ้าของ (ต้อง kill uvicorn เอง) — ตรวจสอบเสมอด้วย sweep_runs ใน timings ของ job ใหม่ ไม่ใช่สมมุติว่าโค้ดใหม่ทำงาน
- **พิสูจน์ปลายทาง:** re-clean หน้าเดิม — sweep_runs 0, **unmasked faded px = 0** (จาก 20,105), กล้องมือถือ/เส้นเพดาน/screentone ครบ ภาพเทียบ: scratch/fading-sweep-off.png
- **ผลข้างเคียงที่ยอมรับ:** ข้อความที่ CTD mask head พลาดภายใน region (ที่เคยอาศัย sweep) จะไม่ถูกกวาดอัตโนมัติอีก — ทางลัดคือ re-clean/force-clean จุดนั้นผ่าน review flow หรือ mask editor

---

## "คลีนแล้วส่วนอื่นจางลง" — residual sweep กวาดเส้นโครงสร้าง แก้แล้ว — 2026-11-05

- **อาการ:** คลีนแล้วเส้น/โทนในบริเวณอื่น (นอก mask) จางลง — วัดจาก job จริง (d2ab5801, region-4): pixel เปลี่ยนนอก mask 23,447 px, กระจุกในวง region+24px (18,056 px = 9.25% ของวง), **unmasked dark→lighter 20,105 px** = เส้นเพดาน/ขอบ/screentone ถูก inpaint
- **ราก:** residual sweep กวาด "unchanged dark component ≥40px ใน region rect+pad24 ทั้งหมด" โดยไม่กรองรูปร่าง — เส้นโครงสร้าง (aspect 52.8/11/14.5) กับก้อน screentone (fill 0.11-0.20) โดนหมด
- **แก้ (`7a5c78b`):** กรองเฉพาะ glyph-like ink — bbox aspect < 8 และ fill ≥ 0.25 (เส้นยาว + ก้อนโปร่งถูกข้าม ตัวอักษรแน่นยังโดนกวาด) — RED ก่อน: fixture เส้นตัดโซน + glyph (fixture ต้องพื้นสว่าง — พื้นเข้มสม่ำเสมอทำ component เดียวรวมกันหมด บทเรียน fixture) → GREEN, suite 263 passed
- **พิสูจน์หน้าจริง:** re-clean หน้าเดิมหลัง restart service — sweep_px 29,413 → **729** (เหลือ glyph จริง), unmasked faded **20,105 → 643 (−97%)**
- **หมายเหตุระบบ:** แก้ pipeline เป็น server-side — service restart (ผ่าน watchdog flow) แล้วใช้ได้เลย ไม่ต้อง rebuild bundle; ผู้ใช้กดคลีนหน้านั้นใหม่ก็หายจาง; watchdog ตัวเก่า (00:46) ตายเงียบเองระหว่างวัน (log ไม่มี stand-down) — ต้องติดตามเรื่องความอยู่รอดของ watchdog เองด้วย

---

## DEFECT เปิด: mask โลโก้หน้าปก (white-on-dark) คลุมตัวถังเข้มทั้งก้อน — 2026-11-05

- **อาการ (ผู้ใช้รายงาน):** หน้า 1 ของ 638800 region-12 = บล็อกโลโก้ชื่อเรื่อง 3 อัน (パパのこと/好きになるとか/ありえない — ตัวอักษรขาวบนถังโลโก้สีเข้ม) — re-clean แล้ว mask คลุม**ตัวถังเข้มทั้งก้อน** ไม่ใช่ตัวอักษร → ถ้าคลีนจะลบงานศิลป์ทิ้ง ผู้ใช้แก้ด้วยปุ่ม **Protect** ได้ทันที (คืน pixel + ปกป้องถาวร)
- **หลักฐานที่วัด (job สด 5effecf6 หน้า 1):** region-12 (494,1133,457×342) = **dialogue/clean conf 0.90**, mask density 53%; overlay (scratch/logo-block-overlay.png) แสดง mask เกาะตัวถังเข้ม ตัวอักษรขาวไม่ถูก mask
- **สมมติฐานที่ทดแล้วหักทั้งหมด (อย่าเริ่มใหม่):** (1) light-inside-mask ไม่แยก — dialogue ปกติ 0.62 สูงกว่าโลโก้ 0.27 เพราะ mask บับเบิล dialogue คลุม interior สว่างถูกต้องตามการคลีนบับเบิล (2) เกาะสว่างที่ถูก mask ล้อม — glyph ต่อถึงขอบ region ไม่เป็นเกาะ (share 44%+42% แตะขอบ) (3) ตัวเลข dark=0.31 กับ dialogue 0.18 ใกล้กันเกินตัด
- **รากที่ชี้ได้:** CTD seed เองชี้ตัวถังเข้ม (seed polarity ผิดบนตัวอักษรขาวบนพื้นเข้ม) — แก้ต้อง re-evaluate polarity/seed ใน refine stage ซึ่งกระทบ mask ทุกหน้า (43 jobs baseline ทำงานดี) → **จัด session เฉพาะ ไม่เอา heuristic กึ่งกลางคืน**
- **แก้รอบนี้แล้ว:** guidance ของ confirm-text gate เสนอ Protect เป็นทางเลือกสำหรับโลโก้/ปก (`899d55d`) + ทางแก้ปลวกก่อนหน้า `374c185` (ชี้ปุ่มยืนยัน)
- **ทางแก้ตัวจริงที่เสนอ (session หน้า):** ใน refine stage — เมื่อ seed ชี้ solid blob เข้มและมี stroke-like inverse ข้างใน ให้ทดสอบ hypothesis สลับ polarity เฉพาะจุด (เทียบ text-likeness ของ component ทั้งสองฝั่ง) พร้อม fixture สังเคราะห์ white-on-dark + regression 43-job

---

## "confirm text before approving its removal mask" — บันไดสิทธิ์ทำงานถูกแต่ข้อความไม่บอกทาง — 2026-11-05

- **เหตุการณ์:** ผู้ใช้แก้ mask จุด #2 (หน้า 2/638800 — หน้า credit) แล้วบันทึก → client ยิง FORCE_CLEAN → service ปฏิเสธ (`pipeline.py:917-918`) เพราะ region ยังไม่เคยยืนยันข้อความ — raw ValueError ลอยขึ้น toast ตรง ๆ
- **บันไดสิทธิ์ทำงานถูก design:** อนุมัติ mask ลบได้เฉพาะเมื่อยืนยันข้อความแล้ว (กันลบข้อความที่ยังไม่รีวิว) — ปุ่มจริงคือ **"ยืนยันว่าเป็นข้อความ"** ในหน้าต่างแก้ Mask (granular authorization row)
- **แก้ (`374c185`):** handleFailure แมป `/confirm text before/` เป็นคำแนะนำไทยที่ชี้ปุ่ม + ทางเลือก re-clean — เทสต์แดงก่อน (39/39) ปิดท้าย tsc 0
- **โน้ต:** ข้อความ toast ใหม่จะขึ้นหลัง rebuild ถัดไป (bundle ปัจจุบัน = build 00:46) — ทางแก้ปัญหาตัวจริง (กดปุ่มยืนยัน) ใช้ได้ทันทีไม่ขึ้นกับ bundle
- บริบทหน้า 2: fresh job พิสูจน์แล้วว่า title/tags/credits = protected/preserve, mask ใน rect นั้น 0.0%, pixel ที่ลบ 0.00% — ถ้า re-clean แล้วไม่ต้องแก้ mask ของ region นั้นเลย

---

## OCR ตายเงียบอีกครั้ง + watchdog ไม่ถูกอาวุธ — 2026-11-05

- **อาการ:** popup "เปิด ocr-service\run.ps1 แล้วลองอีกครั้ง" — uvicorn ตายเงียบ (stderr จบที่ sweep telemetry, ใช้งานสุดท้าย 02:23 คืนก่อน, ไม่มี traceback) **และไม่มี watchdog** เพราะ web/ocr ชุดนั้นถูก start แบบ manual (`powershell -Command node server.js`) ไม่ผ่าน vbs
- **แก้:** รัน launcher flow (rebuild + restart ทั้งคู่ — build ใหม่รวม fix completeness ด้วย ผู้ใช้ re-translate หน้า 35 ได้เลย) + spawn watchdog (PID 24560, mutex กันซ้อนยืนยันแล้ว) + smoke clean จริง: POST /v1/jobs → result 200
- **UI:** hint ตอน service ล่มเปลี่ยนจาก `run.ps1` → `SuperK-Launcher.vbs (watchdog จะเฝ้าให้เอง)` (`ea34c13` + test pin `3e3b5ea`) — run.ps1 เองถูกอีก session แก้ venv-first + ใส่ sweep env แล้ว (จาก commit interrogate-findings)
- **กติกาปฏิบัติ:** เริ่มระบบด้วยการดับเบิลคลิก `SuperK-Launcher.vbs` เท่านั้น — การ start node/uvicorn เองจะไม่มี watchdog เฝ้า
- โน้ตอีก session: launcher tests เขียวหมดแล้ว (เขาแก้ browser-on-reuse เอง) — suite เหลือ fail เดียวคือ `routes.test.ts` model rotation ของเขา

---

## "ยังจับไม่หมด" รอบใหม่ (page 35) — root cause 2 ชั้น + recovery ชั้นที่สอง — 2026-11-05

- **ระบุจุดจาก crop ผู้ใช้:** template match (fine scale ถึง 3.0) ระบุหน้า 35 loc (386,45) score 0.812 — ข้อความที่หายคือ **"I'm cum-ming!"** (อ่านเป็น "sorry man" ครั้งแรกผิด — บับเบิลลายมือเหมือนกันสองอัน ตัวที่ match ผิดคือ "I'm cum-ming!" ที่ (388,48) ตัวจริงยืนยันด้วย full-crop 0.812)
- **ชั้นที่ 1 (ผู้ใช้เจอ):** Gemini **ส่ง bubble นี้มาแล้ว** (gem-35 raw bubble #1) แต่ถูก sfx-veto ตัด — region-1 = (0,0,553x794) role=sfx preserve ครองทั้งควอดรันต์ — บั๊กที่ `67dcc1e` แก้แล้ว แต่ export ของผู้ใช้ (1 พ.ย. 01:04) เก่ากว่า fix (4 พ.ย. 00:15) และแอป rebuild 18:32/restart 18:33 คืนนี้ถึงจะมี fix ใน bundle → **ผู้ใช้ต้อง re-translate หน้า 35 ในแอป** (แปลเก่าถูกแคชไว้)
- **ชั้นที่ 2 (แก้ใหม่ `93fd0f0`):** ถ้า Gemini พลาดที่ page-level เอง จะไม่มีทางกู้เลยเพราะ recovery target มาจาก allowed roles เท่านั้น (gap ที่อีก session เขียนไว้) — แก้: region ใน `sfxExcluded` กลายเป็น recovery target **หลัง allowed ทั้งหมด** แบบ tile 1/4 หน้า (equal-division กัน sliver) + admission สองทาง: tile ใช้ candidate-relative containment (`mostlyInsideCrop` overlap/bubbleArea ≥.35) + `outsideProtectedAreas`, allowed ยังใช้ `anchorsToTarget` เดิม, dedupe กันซ้อน, **missing report ยังนับ allowed-only** (preserve ตั้งใจไม่นับเป็นขาด)
- **พิสูจน์ปลายทาง (live API):** fresh full-page 35 → 5 raw → 5 kept ("I'm cumming!" → "ฉันจะแตกแล้ว!" ผ่าน chain จริง) + tile crop `[0,265,265,530]` → Gemini คืน "I'm cum-ming!" → admitted ผ่าน recoverMissingTranslations จริง, หน้า 35 final 5 bubbles / missing 3
- **comment-sicko จับ 4 MUST KILL:** magic 265 ไม่มีที่มา (เหลือ why บรรทัดเดียว), sliver tile ที่ 531 promille ทิ้ง slot, anchorsInsideTile comment เลี่ยงไม่ได้ให้ rename `mostlyInsideCrop`, findMissingTranslationRegions คัดลอก predicate (derive จาก recoveryTargets แทน) — แก้ครบ
- **ตัวเลข:** completeness 19/19, suite 2092 tests / 2089 pass / 1 fail = `routes.test.ts` model rotation ของอีก session (ส่งต่อ) / tsc 0 — launcher tests ของอีก session เขียวหมดแล้ว (เขาแก้เองในช่วงคืนนี้)
- **เครื่องมือที่เพิ่มใน scratch/repro-638800/:** `match_crop.py`/`match_recent.py` (หา page จาก crop ผู้ใช้), `find_page.py` (Paddle ยังไม่ติดตั้งใน venv — service รัน CTD-only อยู่แล้ว เป็นข้อสังเกตแยก), `verify-35.mts` + `crop_targets.py` (replay recovery จริง)

---

## Production watchdog ตามสั่ง (restart-on-death) — 2026-11-04

- **ที่มา:** ผู้ใช้เลือกให้ทำ watchdog เอง (ต่อจาก forensics รอบก่อน) — ดีไซน์: watchdog วงจรสั้น emit action จากชุดปิด {restart-web, restart-ocr, skip-pause, skip-foreign, stand-down, give-up, no-op}, crash-loop = ≥5 restart/10 นาที → marker + popup เดียวแล้วเลิกเฝ้า, ประสานงานผ่านไฟล์ 3 ตัวใน .superk-runtime (pause ระหว่าง launcher stop/build, stop จาก stop-services, log ต่อ lifetime) + mutex Global กัน watchdog ซ้อน
- **โครง:** `scripts/service-start.ps1` (extract primitive เริ่มบริการจาก start-production.ps1 — env เหมือนกันทุก path, restart ไม่ rebuild ไม่เปิด browser) + `scripts/production-watchdog.ps1` + vbs ปล่อย watchdog คู่กับ pipeline + stop-services เขียน watchdog.stop ก่อน kill + pause wiring ใน start-production.ps1 (WIP ของผู้ใช้ — ไม่ commit)
- **จับ P0 ตอนรีวิวตัวเอง:** delegate ลบ `Get-SuperKPortOwner`/`Test-SuperKHealth`/`Open-SuperKBrowser` ทิ้งโดยไม่ย้าย (เทสต์ผ่านเพราะ mock ชื่อให้ = mock-masking) — แก้โดยย้าย Get-SuperKPortOwner ไป service-ownership.ps1, คืนสองตัวที่เหลือใน start-production.ps1 และ **encode บทเรียนเป็นเทสต์**: dot-source สคริปต์จริงไร้ mock แล้ว assert command surface 13 ตัวครบ
- **Live smoke จับบั๊กที่สอง:** param block ประกาศแค่ $ProjectRoot → -IntervalSeconds/-MaxCycles เป็น null (เทสต์ integration ผ่านเพราะ path stop-marker break ก่อน Start-Sleep) — แก้ param block ครบ 5 ตัว สุดท้าย smoke จริงกับบริการที่รันอยู่: 3 วงจร no-op, exit 0, PID บริการก่อน/หลังเท่ากัน (ไม่แตะ)
- **comment-sicko:** รับ KILL ทั้ง venv-fallback ที่ชี้ไปเก่าที่ไม่มีแล้ว (+branch), pid file ไร้ผู้อ่าน (ลบทั้งกลไก), `name` key ตายใน serviceState, parity comments ครึ่งเท็จ (env extraction ร่วมกับ run.ps1 = ค้าง hand-off) และ pin-mutex comment อธิบายบทบาท GC
- **ตัวเลข:** เทสต์ใหม่ 9/9 (รวม live-process stand-down + parse + command surface), suite เต็ม 2076 tests / **2073 pass / 2 fail = launcher reds ตัวเดิมของอีก session** / 1 skip, tsc 0 error, commit `01275b6` (start-production.ps1 ยัง WIP ไม่ commit — ผู้ใช้ commit/push เอง)

---

## Forensics: Next prod ตายเงียบคืนเดียว 2-3 ครั้ง (web-error.log ว่าง) — 2026-11-04

- **หลักฐานที่เก็บได้ (Event Log + WER + processes สด):** node ไม่มี Application Error 1000 / WER report เลย = ไม่ hard-crash, ไม่มี Resource-Exhaustion 2004, Defender ไม่มี detection, ไม่มีเทสต์/สคริปต์ใน repo ที่ kill บริการจริง (launcher tests mock หมด, nextServerHarness reuse prod ถ้าตอบ, stop-services.ps1 ไม่มีใครเรียก) เครื่องโดนแรงกดดัน memory ทั้งคืน: RADAR_PRE_LEAK_64 ชี้ ZenlessZoneZero.exe 00:04 + Kernel live dump 1a8/1b8 ซ้ำ 19:26→23:14 (RAM 31.9GB เหลือว่าง 10.5GB ตอนตรวจ)
- **รูทคอสต์เชิงระบบที่ยืนยันได้: สคริปต์ทำลายหลักฐานเอง** — `Start-Process -RedirectStandardError` truncate ไฟล์ทุกครั้งที่ start ใหม่ ดังนั้น "web-error.log ว่าง" ไม่ใช่หลักฐานว่าตายเงียบ แต่เป็นหลักฐานว่า stderr ของ run ที่ตายถูกลบทิ้งด้วยการ restart และหลัง start จบไม่มี supervisor เฝ้า (อีก session มี red test ระบุ contract แล้วแต่ไม่มี restart-on-death)
- **ตายที่เห็นสดรอบหนึ่ง:** web ที่สคริปต์ปล่อย 00:16:28 หายไปภายใน ~51 วิ (stderr 0 ไบต์) ตัวที่รันอยู่ตอนนี้คือ manual launch 00:17:19 ของอีก session (cmdline relative path) — ตายเองหรือโดนสลับเพื่อ debug แยกไม่ออก
- **สรุป:** ตัว killer ระบุตัวไม่ได้จากหลักฐานที่เหลือ (ถูก truncate ทำลาย) ตัวเลือกที่เหลือคือ node จบเองแบบเงียบ (v8 OOM จาก commit pressure เป็นตัวเชื่อหลักเชิงบริบท — พิมพ์ stderr แล้วโดนลบ) หรือโดน TerminateProcess ภายนอก
- **แก้แล้ว (start-production.ps1 ของผู้ใช้ — WIP ไม่ commit):** หมุน log ต่อ run เป็น `web-<stamp>.log` ฯลฯ ครบ 8 stream (build/assets/ocr/web + error) เก็บ 15 ไฟล์ล่าสุดต่อ stream → การตายครั้งหน้าจะเหลือ stderr ให้อ่าน PARSE_OK + launcher tests เท่าเดิม (แดงเฉพาะ 2 ตัวเดิม)
- **ตัดสินใจค้างให้ผู้ใช้:** (1) จะเอา watchdog restart-on-death ไหม — แนะนำให้อีก session ใส่ใน launcher redesign ที่กำลังทำ (red test มีอยู่แล้ว) จะได้ไม่ชนกัน (2) contract ขัดกันเอง: เทสต์ของอีก session ต้องการ browser เปิดทุกครั้งที่ start สำเร็จ (รวม reuse) แต่ guard `$webWasRunning` ในสคริปต์ผู้ใช้ตั้งใจกัน tab ซ้อน — ต้องเลือกฝ่ายใดฝ่ายหนึ่ง

---

## รีวิว fresh-eyes ทั้งระบบ + แก้ P1 ทั้งสามจุด — 2026-11-04

- **รีวิว (ห้ามใช้ความจำ ตามสั่ง):** explorer 3 ตัว sequential (โควตา agent ขนานได้ 1) — frontend / Python service / tests+ops ที่ HEAD ขณะนั้น `9873ea0`→`691886b` (อีก session commit คู่ขนานตลอด) ผล: P1 ×3, P2/P3 รวม ~20, suite จริง 2065 tests / 2 fail deterministic (launcher tests), tsc 0, eslint 1 error committed (`lib/translationOverlay.ts:89:9`), `vitest.config.ts` untracked เงาทับ `.mts` ทุก run ใช้ config ที่ไม่ได้ commit
- **P1-1 sweep กิน PRESERVE (แก้แล้ว):** `region_cover` ของ residual sweep สร้างจาก `refined.regions` ทั้งชุด → ข้อความ SFX/review/low-confidence ที่ safe mode ตั้งใจเก็บไว้ (และ region ที่เพิ่ง restore หลัง verify ไม่ผ่าน) โดน diff mask จับแล้ว LaMa ลบ แก้: filter จาก `records` — `REPAIRED` เสมอ + `NEEDS_REVIEW` เฉพาะ all-text (all-text commit candidate ทั้งที่ verify fail ที่ `pipeline.py:515, 689-690`) — premise REPAIRED-only ของฉันแตกเทสต์เดิมแล้ว delegate วัดสาเหตุจริงก่อนแก้ RED→GREEN: `2 failed, 32 passed` → `34 passed` / suite 262 pass 3 skip
- **P1-2 optimistic discard ลบผล final (แก้แล้ว):** `complete()` ใช้ `markPageDirty` ซึ่ง bump revision เสมอ → ownership check เป็น false หลัง optimistic สำเร็จทุกครั้ง แล้ว `.then` ลบ cache ถ้า final เสร็จก่อน = ลบผล final spec แรกของฉัน (ทิ้ง revision clause คง `.then`) พิสูจน์ใช้ไม่ได้ (discard tests เดิมแตก 3 — abort/replace เกิดหลัง optimistic จบ) โครงสร้างใหม่: run-scoped `discardOptimisticResidue` + `finally` ของ performTranslation ลบตอน run จบไม่มี final **comment-sicko เจอรู:** abort ระหว่าง paint ค้าง → finally ลบก่อนแล้ว `complete()` เขียน residue คืน ปิดด้วย `signal` param + `signal?.aborted` ใน guard ของ `renderAndCacheTranslation` RED→GREEN: residue ถูกเขียนคืนตามเทสต์ใหม่ → ไฟล์ 11/11 pass
- **P1-3 batch typography ไม่ bump revision (แก้แล้ว):** `useWorkspaceController` เขียน `bubbleCacheRef` โดยไม่ mark → baked render ค้างฟอนต์เก่า (wire มีอยู่แล้วใน orchestrator return แค่ไม่ได้ destructure) mark หลัง write ทั้ง batch-apply และ manual-bubble — หมายเหตุ: markPageDirty ทำ remnant confirmation หลุดต่อหน้าเหมือน `setTextStyle` ทำอยู่แล้ว
- **ตัวเลขปลายทาง (HEAD `38e0310`):** vitest 2065 / 2062 pass / 2 fail = launcher tests ของอีก session (ยืนยันชื่อแล้ว), tsc 0, eslint ไฟล์ที่แตะ 0 errors 5 warnings เดิม, ประสานงาน: ไฟล์ที่แก้ไม่ทับกับ `67dcc1e`/`569907a`/`38e0310` ของอีก session (เช็ค git log ต่อไฟล์ก่อน commit)
- **ส่งต่ออีก session / ค้างตัดสินใจ:** launcher tests 2 ตัว + lint error `translationOverlay.ts:89` เป็นโค้ดเขา, `vitest.config.ts` untracked ค้าง (BOM ด้วย), `lib/server/rateLimiter.ts` untracked แต่ suite เขียวเพราะมัน, Next prod ล่มเอง 2 คืน (web-error.log ว่าง — อีก session เขียนไว้ใน entry ถัดลงไป ยังไม่มีใคร root-cause)

---

## จับข้อความไม่หมด (638800) — root cause 2 กลไก + แก้ scope/recovery/model — 2026-11-04

- **อาการที่ผู้ใช้รายงาน:** ระบบแปลยังจับข้อความไม่หมด (ZIP 638800, ห้ามดูแคช E:\SuperK\SuperK_Translations (41).zip — ทำ fresh repro จาก ZIP ต้นฉบับใน Downloads)
- **วิธีวัด (ไม่เปิดดูภาพ 18+):** harness ใน `scratch/repro-638800/` (run.mts/analyze.mts/experiment.mts/make_crops.mts/replay.mts + crop.py วิ่งด้วย venv python -I) ยิง CTD (`POST /v1/jobs`, mode=safe) คู่กับ `/api/translate` (normal path) ทั้ง 36 หน้า → บันทึกผลไว้ `F:/manga-cache/repro-638800/data/` แล้ว replay filter chain ตัวจริงจาก repo (tsx import โมดูลจริง) — **ข้อค้นพบสำคัญ: ผลจาก /result เป็น snake_case (`text_role`) ต้องผ่าน decoder ของ `lib/cleaning/client.ts` ก่อน ไม่งั้น scope มองไม่เห็น role และวัดคลาด**
- **ตัวเลขที่วัดได้ (รอบเดียว/หน้า, Gemini ไม่ deterministic — ตัวเลขของรันผู้ใช้จริงจะต่างแต่กลไกเดียวกัน):** raw 381 bubbles → filter ทิ้ง **60 (16%) ทั้งหมดเพราะ overlap region ที่ CTD ติดป้าย `sfx` ภายใต้ sfxMode=ignore (default)** — region พวกนั้นคือพื้นที่ artwork ใหญ่ (672×662, 638×815 px) ที่มีบับเบิลบทสนทนาธรรมดาอยู่ข้างใน (Gemini label `dialogue` ถูกทุกตัว) + CTD เจอ region dialogue/narration **33 จุด** ที่ไม่มี bubble ครอบเลย
- **กลไก A (Gemini มองข้าม):** recovery ที่มีอยู่ (`recoverDetectedOmissions` → `recoverMissingTranslations`) เอามา replay ตรง ๆ พบว่ากู้ได้จริงแค่ **~7/315 จุด (2.2%)** เพราะ (1) cap 6 crops/หน้าโดน region `review` 149 จุดกิน slot (dialogue บางจุดตกไปอยู่ลำดับ 7+), (2) admission `covers()` ต้องครอง ≥0.6 ของพื้นที่ target ทั้งหมด แต่ region หลวมกว่ากล่องข้อความ → ตก 117/124 candidates (บางตัว ovT 0.57-0.59 แทบผ่าน), (3) crop ครึ่งหนึ่งเจอข้อความจริง (thai-ratio ~1.0) แต่ถูกปฏิเสธ
- **บั๊กแถมที่เจอ:** model `gemini-3-flash` ใน `FIXED_IMAGE_MODELS` **404 จริงบน API** (comment ในไฟล์ยอมรับเองว่าเคย 404 แต่ยังทิ้งไว้ใน Auto rotation) — เจอสด 2 ครั้งระหว่างยิง crop recovery
- **แก้ (RED ก่อน GREEN, push origin/main):** `2f12ad8` test spec ก่อน → `67dcc1e` fix: `translationScope("ignore")` ย้าย sfx-policy region ไป bucket ใหม่ `sfxExcluded` (เลิก veto bubble — protected ยัง veto เหมือนเดิม) + recovery เรียง target dialogue/narration ก่อน review ผ่าน `allowedRoles` + admission ใหม่ `anchorsToTarget` (≥0.35 ของ target + area ratio ≤8) → `569907a` ลบ gemini-3-flash ออกจาก rotation (+ fixture canonical order ใน localRequestProtection/dynamicRoutingRoutes) — session คู่ขนาน push `38e0310` ต่อท้ายให้
- **ผลตรวจหลังแก้ (ข้อมูลชุดเดิม):** dropped 60 → **0** (kept 381/381), recovery กู้ได้ **7 → 16 จุด**, จำนวน "missing" ที่ UI โชว์สมเหตุสมผลขึ้นเพราะ coverage นับแบบ anchor; suite เต็ม 2054 pass / **5 fail ที่เป็นของเดิม** (desktopLauncher, productionLauncher, useTranslation.sourceSize ×3 — ยืนยันด้วย stash เทียบ baseline; tree ยังมี WIP ค้างที่ไม่ใช่ของฉัน: hooks/useTranslation.ts, ocr-service/app/pipeline.py, test_pipeline.py, sourceSize test), tsc 0, eslint 0 errors
- **ข้อจำกัดที่ค้าง:** ข้อความ dialogue ที่ Gemini ไม่ box เลยและอยู่ "ใน" region sfx จะยังไม่ถูก recover (target มาจาก allowed เท่านั้น); bubble ที่กลับมาแปลบน region ที่ preserve ไว้จะ render ไทยทับอังกฤษเดิม (text-only render, ไม่มี boxFill) — ผู้ใช้ re-clean region นั้นต่อได้ใน UI; Next prod ล่มเอง 2 ครั้งคืนนี้ (web-error.log ว่าง — ยังไม่ทราบสาเหตุ, รีสตาร์ทผ่าน start-production.ps1 แล้วทั้งสองครั้ง ล่าสุด build ใหม่มี fix แล้ว)

---

## เล่ม 638800 (อังกฤษ→ไทย 36 หน้า, ฟอนต์ Itim) + ต้นตอความช้าของการคลีน + สลับ onnxruntime — 2026-11-01

- **งาน:** ผู้ใช้ให้ ZIP 638800 (Arimura Daikon, ต้นฉบับอังกฤษ, 36 หน้า) พร้อมสั่งฟอนต์ Itim — ตรวจแล้ว Itim เป็นค่าเริ่มต้นของแอปอยู่แล้ว (`lib/customFonts.ts`) — แปลครบ 36/36 หน้า: **373 bubbles, t-field ไทยล้วน (latin=0, cjk=0 — คำสั่งห้ามละตินใน t ผ่านทั้งที่ต้นฉบับอังกฤษ), flash-lite attempt=1 ทุกหน้า, เฉลี่ย 5.6 วิ/หน้า**
- **ต้นตอความช้า (ผู้ใช้ถาม "ทำไมช้าขนาดนี้ ควรจะเร็วกว่านี้ไม่ใช่หรอ"):** อ่าน `timings_ms` จาก GET /v1/jobs/{id}/result → detect 1.0s / refine 0.2s / **clean 162s (lama_inference_count=1 = forward pass เดียว full-page!)** / verify 1.4s → ไล่โค้ดพบว่า **Big LaMa รันผ่าน ONNX Runtime (`models/anime-manga-big-lama.onnx` 206 MB) ไม่ใช่ torch** (`cleaners/lama_large.py`: "the shipped Windows runtime intentionally does not require PyTorch") และ **onnxruntime 1.28.0 ที่ลงอยู่เป็นตัว CPU-only** (providers = [Azure, CPU]) ทั้งที่ `ort_utils.py` เตรียมระบบ GPU ไว้ครบ (preferred_providers, เติม CUDA DLL จาก torch/lib, CPU fallback) — สรุป: torch+cu130 ที่สลับก่อนหน้าไม่ใช่ชิ้นส่วนที่ขาด (red herring — torch ไม่ใช่เครื่องยนต์คลีน)
- **สลับ onnxruntime (ผู้ใช้อนุมัติ DirectML ผ่าน AskUserQuestion):** `pip uninstall onnxruntime` + `uv pip install onnxruntime-directml` (1.24.4 — ต้อง uninstall ก่อนเพราะ import name เดียวกัน) → providers มี DmlExecutionProvider → **คลีน 167–330 วิ/หน้า → 3.1–8.6 วิ/หน้า (~45×) — 35 หน้าที่เหลือจบใน ~2 นาที** (หน้า 1–4 โดนคลีนไปก่อนสลับ — โมเดลเดียวกัน ผลลัพธ์เท่ากัน)
- **คำเตือนสภาพแวดล้อม:** lock file จะดึงกลับเป็นตัว CPU ทั้ง torch (+cpu) และ onnxruntime (1.28) เมื่อ rebuild venv — ต้องสลับซ้ำทั้งสอง (บันทึกใน memory แล้ว); ตรวจ provider ด้วย `onnxruntime.get_available_providers()`; กฎ: อ่าน `timings_ms` ก่อนตั้งทฤษฎี
- **รายงาน Itim:** `C:\Users\PC\.zcode\v2\visualizations\8d94d...\manga-translate-638800.html` (1006 KB — ต่ำกว่าลิมิต 1 MB แบบเฉียด) — 36 tabs + overlay กล่องไทยฟอนต์ Itim (Google Fonts link — CSP อนุญาต) + ตารางต้นฉบับ↔ไทย; บทเรียนขนาด fragment: 36 หน้า×373 bubbles ต้องย่อภาพ 260px/q32 (559 KB) + ตัด data-tooltip/sr-only ที่ซ้ำกับตาราง
- **Commit status:** ไม่มีการแก้โค้ด repo รอบนี้ (แก้แค่สภาพแวดล้อม venv: torch cu130 + onnxruntime-directml); ส่วนขยายอนาคต: onnxruntime-gpu + CUDA 12 DLL เร็วกว่า DirectML ได้ แต่เสี่ยง DLL hell

### ต่อ: ผู้ใช้ทดลองในแอปจริงแล้วช้า (~2-3 นาที/หน้า) — ต้นตอ NSFW bypass slicing — 2026-11-01

- ผู้ใช้กดแปลเล่ม 638800 ในแอป → progress bar 6 นาทีแล้วผ่านแค่ 3/36 (6%) + banner "พบปัญหาบางอย่าง" — log ฝั่ง OCR เร็วปกติ (job จบในไม่กี่ poll) = คอขวดอยู่ฝั่ง translate ในแอป
- **ต้นตอ (hooks/useTranslation.ts):** โหมด NSFW bypass ซอยหน้าเป็น 6 ชิ้น (3×2) แล้ว**แปลเรียงลำดับ** = 6 Gemini calls/หน้า + หน่วง 1 วิระหว่างชิ้น; ขั้นเติมคำแปลที่ตกหล่น (recovery) ตัด crop ราย bubble ด้วย **PNG เต็มคุณภาพ** (payload หนัก 1-3 MB) + isRetry rotation ต่อชิ้น
- **แก้ 2 จุด (minimal):** (1) 6 slices ยิง **Promise.all พร้อมกัน** — เก็บผลแล้วรวมตามลำดับชิ้นเดิม (dedupe priority คงเดิม), semantics การ abort (cancel / retryable 429) คงเดิม, ตัด sleep ระหว่างชิ้น (2) recovery crop เปลี่ยน PNG → **JPEG 0.9** (payload -70% สอดคล้อง slice หลักที่ใช้ JPEG 0.8) — tsc 0 / eslint 0 errors / vitest tests/translation+api **541 passed** / build ใหม่ + restart แล้ว (frontend 200 @ 5 ms)
- **ผู้ใช้ต้องทำ:** หยุด run เดิมในแอป → Ctrl+Shift+R → เริ่มแปลใหม่ (โค้ดเก่ายังอยู่ในแท็บเดิม) — คาดหวัง stage ซอย 6 ชิ้นลดจาก ~40-70 วิ → ~8-12 วิ/หน้า
- **Commit status:** hooks/useTranslation.ts แก้แล้ว **ยังไม่ commit** (รอ com push ถัดไป)

### ต่อ: ทำให้ NSFW bypass ไม่กินโทเคน — full-page pre-pass — 2026-11-01 (user ถาม "มีวิธีไหม")

- **ดีไซน์ใหม่:** เปิด bypass แล้วจะ**ลองส่งทั้งหน้า 1 call ก่อน** (ปุ่มสถานะ "กำลังแปลทั้งหน้าก่อน (ประหยัดโทเคน)") — ได้ bubbles > 0 = จบ ใช้ 1 call; ตอบว่าง/parse พัง (soft refusal / miss) เท่านั้นที่ตกไปซอย 6 ชิ้น (parallel แล้ว) — เหตุผล: ทดสอบจริงเล่ม 638800 ผ่านทั้งหน้า 36/36 โดยไม่ต้องซอย
- **ผล token:** เดิม bypass = 6 calls/หน้าทุกหน้า (~6× prompt ใหญ่); ใหม่ = ~1 call/หน้าสำหรับหน้าที่ผ่าน, จ่าย 6 calls เฉพาะหน้าที่โมเดลปฏิเสธ → ประหยัด ~80% ในเล่มทั่วไป; หน้าเปล่าจริง ๆ จะยังซอย (6 calls เปล่า) — ยอมรับได้เพราะไม่รู้ว่าเปล่าก่อนลอง
- **เทส:** 4 เทสเดิมแดงเพราะ assert `toHaveBeenCalledTimes(6)` (สัญญาเดิม bypass = 6 calls) — พฤติกรรมอื่น (malformed → fail โดยไม่ cache) ยังถูกต้อง → อัปเดต assertion เป็น 7 (1 pre-pass + 6 slices, มี comment) ทั้ง imageLateEdges/imageLatency → **541/541 ผ่าน**, tsc 0, build + restart แล้ว
- **start-production.ps1 (WIP) แก้เพิ่ม:** เปิด browser เฉพาะ cold launch (web ไม่ได้รันตอนเริ่ม) — รีสตาร์ทซ้ำไม่เด้งแท็บกองอีก; ยืนยันแล้วว่า restart รอบนี้ไม่มีแท็บใหม่
- **Commit status:** hooks/useTranslation.ts + เทส 2 ไฟล์ + start-production.ps1 (WIP) — รอ com push

### ต่อ: เทส token saver กับภาพจริง (ผู้ใช้สั่ง "ไปทดสอบกับภาพจริงเลย") — 2026-11-01

- เทสด้วยสคริปต์ที่เลียน flow ใหม่เป๊ะ (pre-pass ทั้งหน้า → ซอยเฉพาะเมื่อว่าง; slice geometry 3×2 overlap 15% JPEG 0.8 ตามแอป) บน 4 หน้าจริง: **638800 หน้า 20 = 1 call / 9 bubbles (3.5s), หน้า 36 = 1 call / 10 bubbles (4.1s)** — token saver ทำงาน; **638800 หน้า 2 = pre-pass ตอบว่าง (flash-lite variance — หน้าเดิมเคยให้ 23 bubbles เมื่อ ~1.5 ชม.ก่อน!) → fallback ซอย 6 ชิ้นเก็บได้ 11 bubbles** = ระบบจัดการ soft-miss ได้สวย (พลาดทั้งหน้าไม่ใช่ความล้มเหลวอีกต่อไป); **680284 หน้า 9 (ไม่มีข้อความ) = 7 calls จบเป็น 0 bubbles** (trade-off ที่รับไว้)
- รวม 16 calls เทียบแบบเก่า 24 (4 หน้า×6); บนเล่มเต็ม 36 หน้าที่ผ่านหมด = 36 เทียบ 216 (~83% ประหยัด)
- สคริปต์ `F:\manga-cache\temp\superk-bypass-realtest.mjs` + slices ที่ `bypasstest/{p20,p36}` — บทเรียน: สคริปต์รอบแรกลืมสร้าง slice ให้เล่ม 638800 (ENOENT) — แก้แล้ว rerun

### ต่อ: diagnostic report ของผู้ใช้ เฉลยปริศนา bypass + บทเรียนการรีสตาร์ท — 2026-11-01

- ผู้ใช้ส่ง System Diagnostic Report (50 entries, 44 errors) — ถอดรหัสได้: **มวล "Failed to fetch" (การคลีน) + หน้า 5/36, 6/36, 7/36 Network error ช่วง 22:47 เกิดจากผมหยุด/รีสตาร์ท web+OCR กลางการแปลของผู้ใช้** (ช่วงสลับ DirectML และตอน build หลังแก้ parallel slices) → หน้าที่ตกในช่วงนั้นรวมเป็น failure groups → banner "พบปัญหาบางอย่าง" → หน้าต่าง diagnostic เสนอปุ่ม "เปิด NSFW bypass แล้วลองใหม่" → ผู้ใช้กด → **bypass เปิดค้างทั้ง session = ปริศนาที่ช้าทั้งเล่มเฉลยแล้ว (ไม่ใช่ผู้ใช้ตั้งใจเปิดจาก Settings)**
- **Gemini upstream ก็แสบจริงช่วงนั้น**: 502 "Gemini rejected" / 504 timeout / GEMINI_ROUTE_COOLDOWN (12s) — server จัดการครบ (retryable → หมุนคีย์/โมเดล → งานผ่านหมด) และบางส่วนมาจาก burst เทสของผมเอง (24 calls/5 นาที ตอน 23:08-23:11 ก็โดน 502/504 แต่ retry รอด)
- **สถานะ ณ 23:28+: เขียวหมด** — smoke translate ล่าสุด 23 bubbles / attempt=1 / 6.8s; error สุดท้ายใน log = 23:11 (เทสของผม) เงียบต่อเนื่อง
- **บทเรียนสำคัญ (จำเข้า memory): อย่ารีสตาร์ท service ตอนผู้ใช้กำลังรันงาน — เตือน/ขอให้หยุดก่อนเสมอ** มิฉะนั้นงานผู้ใช้พังกลางทางแล้วผู้ใช้ต้องเดาเองว่าทำไม

### ต่อ: ไล่ mask refinement (ผู้ใช้สั่ง) → residual sweep — 2026-11-02

- **วัดหลักฐานก่อนแก้ (ไม่เปิดดูภาพ):** ยิง detector ใส่ภาพหลังคลีน → เจอ 3-7 regions/หน้า; edge-density ต่อ region = **5/7 เป็นข้อความจริง** (อีก 2 = ลูกโป่งเปล่า false positive) — เศษมีจริง
- **จุดที่ผิดพลาดระหว่างทำ (จำไว้):** (1) confidence 0.93-0.97 ที่เห็นใน result regions คือ **eligibility/route confidence ไม่ใช่ confidence ของ detector blocks** — blocks จริงบนภาพคลีนต่ำกว่า 0.5 ทั้งหมด → gate 0.5 บล็อกหมด (ลดเหลือ 0.35 = พื้นของ detector) (2) CTD **mask head** ให้ prob ต่ำบนภาพคลีนบางส่วน แม้ YOLO จะเจอ → sweep ต้องสร้าง synthetic glyph prob ด้วย **Otsu ต่อ block + polarity ตามขอบ** (เหมือน extractGlyphInk ฝั่ง client) แล้วค่อยส่งเข้า self.refiner (3) `LetterboxTransform` ไม่ได้ import → NameError โดน best-effort catch กลืนเงียบ (จับได้จาก full.calls==1 ในเทส)
- **ของที่ส่งมอบ (TDD, 258 pytest + ruff ผ่าน):** `SUPERK_RESIDUAL_SWEEP=1` (ใน start-production.ps1 แล้ว) → หลัง region loop: detect(clean) → blocks conf≥0.35 → Otsu glyph candidates ต่อ block (ข้าม flat: std<6) → self.refiner ขัดเกลา → residual mask = glyphs & ~(eligible|refined.mask) & ~protected → LaMa 1 call → metrics `residual_sweep_runs/pixels` ใน timings; พร้อม WARNING diagnostics ลง ocr-error.log
- **ผลจริงแบบตรงไปตรงมา:** sweep ยิงได้ (319 px หน้า 20) แต่เศษรวมลดไม่ชัด — เพราะเศษแบ่งเป็น 4 ประเภท (จากการ match rects กับ main-pass records): **(A) detector miss ตั้งแต่ต้น** (overlap 0.00 — blocks ไม่ยอมเกิดบนภาพคลีน แม้ gate 0.35 → sweep มองไม่เห็น) **(B) LaMa ลบไม่หมด** (region-7 residual=0.37 หลัง escalate 3 ครั้ง — คนละศึกกับ sweep) **(C) SFX-policy ปกป้อง** (region-4 — ผู้ใช้สลับ SFX=แปล แก้ได้) **(D) needs_review ตามดีไซน์ safe** (SFX=แปล ก็จัดการ)
- **สรุปให้ผู้ใช้:** ตัวหลักที่แก้ความชอกของผู้ใช้ = สลับ SFX → แปล (all-text) + sweep เป็นเซฟตี้เน็ตชั้นท้าย; (A) แก้ได้ด้วยการลด `confidence_threshold` ของ detector (0.35 → ~0.25) แต่เสี่ยง false positive บนงานศิลป์ — ทำเป็น opt-in ภายหลัง; (B) ต้องปรับคุณภาพ inpainting (เช่น ทำ LaMa ซ้ำเฉพาะ region ที่ residual สูง) — งานหน้า
- **Commit status:** pipeline.py + tests/test_pipeline.py แก้แล้ว **ยังไม่ commit** (รวมกับ useTranslation.ts + เทส + launcher + start-production.ps1 WIP รอ com push)

### ต่อ: คลีนรอบสองจากกล่อง Gemini (ผู้ใช้อนุมัติ "สร้างเลย") — 2026-11-02

- **หลักฐานปิดเคส:** วัดด้วยกล่อง bubble จาก Gemini เทียบภาพหลังคลีน (edge-density ต่อกล่อง) → **19/23 bubbles บนหน้า 2 ยังมีตัวหนังสือค้าง** — CTD detector มองเห็นแค่ ~4-6 จาก 23 = รากของ "คลีนไม่หมด" ที่ detector-based sweep ช่วยไม่ได้
- **ดีไซน์ (ใช้ของเดิมทั้งหมด):** หลังแปลแต่ละหน้าเสร็จ → `runResidueCleanup(pageUrl, coloredBubbles)` (useTranslation) → ผ่าน `onTranslationResidueCleanup` (wiring: controller → useTranslationOrchestrator → useCleaningOrchestrator.handleCleanupResidues) → `useCleaning.cleanupResidues`: luma จาก cleanBlob (createImageBitmap+canvas) → `buildResidueMask` (lib/cleaning/residueMask.ts — extractGlyphInk ต่อ box, รวม ink, ข้าม box ที่ ink < minInkPixels 120) → ถ้า pixels ≥ 200 → mask PNG → **`inpaintCrop()` → POST /v1/clean/crop (endpoint ที่มีอยู่แล้ว — sync inpaint + featherBlend)** → อัปเดต resultsRef (cleanBlob/cleanUrl) → `syncTranslationAfterClean` เรนเดอร์ทับ
- **ทดสอบ:** residueMask.test.ts 4/4 (ink ตรง box, ข้าม noise < minInk, ภาพสะอาด = 0, malformed boxes ไม่ throw) — รวม **tsc 0 / eslint 0 errors / 545 vitest ผ่าน** / build + restart (ไม่เด้งแท็บ ✓)
- **พฤติกรรม:** best-effort — ล้มเหลวกลางทางไม่กระทบการแปล (try/catch ครบ); หน้าที่ไม่มีเศษ (pixels < 200) ข้ามทันทีไม่เปลือง API; งาน LaMa ~1 call ต่อหน้าเฉพาะหน้าที่มีเศษ
- **Commit status:** เพิ่ม lib/cleaning/residueMask.ts + tests/cleaning/residueMask.test.ts (ไฟล์ใหม่) + แก้ 5 hooks — **ยังไม่ commit ทั้งหมด รอ com push**

### ต่อ: parallel page translation (ผู้ใช้เลือกทางเลือก 3) — 2026-11-02

- **ที่มา:** ผู้ใช้รายงาน "30 นาทีได้ 10 หน้า" — พิสูจน์แล้วว่า OCR/คลีนเร็ว (0.5-5.9 วิ/job จาก 50 jobs) คอขวดคือ **Gemini upstream อืด/ปฏิเสธเป็นระลอก** (probe สด: หน้า 2 = 49.7s attempt=2; ปกติ 5.6s attempt=1) — ผู้ใช้เลือกแก้ด้วยการแปลหลายหน้าพร้อมกัน
- **ดีไซน์:** handleTranslateAll รื้อ consumer loop เป็น **worker pool** — `processOnePage(i)` มีเนื้อ per-page เดิมเกือบเป๊ะ (prep gates + performTranslation + retry ≤2 + failure groups + quota abort) — `processWorker` ดึง position ถัดไปจาก indicesToProcess; **PARALLEL_PAGES = parallelPages ?? 1** (default sequential = สัญญาเดิมของเทส) และ **useTranslationOrchestrator ส่ง 2 ให้ production**; ตัด cooldown ระหว่างหน้า; progress แบบรวม (`กำลังแปล N หน้าพร้อมกัน · เสร็จ X/Y`); quota → batchController.abort + quotaAborted flag หยุดทุก worker; cancel/signal เช็คทุกจุดเดิม
- **บั๊กที่จับได้จากเทส (สำคัญ!):** worker แรกของผมใช้ `nextCursor` เป็น page index ตรง ๆ — แต่มันคือ **position ใน indicesToProcess** — full-book (position==index) ไม่เห็นพัง แต่ **targeted retry (indicesToProcess=[1]) ชี้หน้าผิด** — เทส "restores cached edits after cancellation" จับได้ → แก้เป็น `const i = indicesToProcess[position]`
- **ผลตรวจ:** tsc 0 / eslint 0 errors / **542 tests translation+api ผ่านหมด (เพิ่มเทส parallel: 2 หน้า blocked → maxInFlight=2 → ทั้งคู่ cache)** / build + restart แล้ว
- **ผลลัพธ์ที่คาดหวัง:** ตอน upstream อืด — 2 หน้ายิงพร้อมกัน → wall time/เล่มลด ~ครึ่ง; ตอน upstream ปกติ — 10-15 นาที/เล่มเท่าเดิม (คู่แข่งคือ 12-key pool รองรับไหว)
- **Commit status:** hooks/useTranslation.ts (worker pool + parallelPages option) + useTranslationOrchestrator.ts (ส่ง 2) + ไฟล์อื่น ๆ ที่ค้าง — **ยังไม่ commit รอ com push**

### ต่อ: parallelPages 3 + คิวคลีนล่วงหน้า 8 (ผู้ใช้เลือก "ทั้งคู่") — 2026-11-02

- **อธิบายคณิตก่อน:** คลีนล่วงหน้าเพิ่ม ≠ เร็วขึ้น — คลีน (2-5 วิ) วิ่งนำหน้าแปล (20-50 วิ) อยู่แล้วและจอดที่ cap เสมอ; wall time รวม = max(คลีนรวม ~2 นาที, แปลรวม ~15-25 นาที) — ผู้ใช้เลือก "ทั้งคู่" ตามที่เสนอ
- **แก้ 2 ค่า:** `parallelPages: 3` (useTranslationOrchestrator ส่งให้ production) + pump cap `preparationQueue.size < 8` — เช็ก ResourceBudgetManager ก่อน: budget = 6% RAM cap 128MB-1GB (เครื่อง 32GB → ~1GB) — 8-11 หน้าล่วงหน้า ≈ 50-110MB ปลอดภัย ไม่ trigger eviction
- **เทสอัปเดต:** "cleans three future pages serially" → prefetch-cap contract ใหม่ (cleaned [0..5] บนเล่ม 6 หน้า, secondaryMessage มี "5") — **546/546 ผ่าน**, tsc 0, build + restart (ไม่เด้งแท็บ ✓)
- **ผลคาดหวัง:** แปล 3 หน้าพร้อมกัน = throughput ช่วง upstream อืดเพิ่มจาก 2× → 3×; ตอน Gemini ปกติ = เดิม (10-15 นาที/เล่ม); คิวคลีน 8 = สำรองหน้าคลีนแล้วไว้เยอะ ไม่กระทบเวลา
- **Commit status:** รวมทุกงานค้าง — **ยังไม่ commit รอ com push**

### ต่อ: sweep v2 (diff-based) — ผู้ใช้ส่งภาพ "คลีนไม่หมด" แล้ววัดจริง — 2026-11-02

- **ผู้ใช้ถูกตลอด:** วัดด้วย diff-based metric (unchanged ∧ dark ∧ component ≥40px ในกล่อง Gemini) → หน้า 2 มีเศษจริง **40 ก้อน / 20,051 px** — ข้อความจริงหลุดจริง ตามที่ผู้ใช้เห็น
- **ต้นตอแท้ (แทนที่ทฤษฎีเดิม):** detector YOLO เห็นครบ (21/23 regions) แต่ **CTD segmentation head แทบตันกับตัวหนังสืออังกฤษ** → mask_refiner ได้ mask เล็กเกิน → LaMa ลบได้แค่เสี้ยว → 20k px ค้าง และ residual probe (ตาเดียวกัน) ก็ตัน → รายงาน "repaired" ทั้งที่เหลือ; ส่วน "19/23" ที่ผมวัดก่อนหน้าด้วย edge-density = **ปน screentone false positive** (จุด halftone นับเป็นข้อความ) — เครื่องมือวัดเก่าโกหกสองทาง
- **ระหว่างทางเจอ 2 จุดที่ต้องแก้:** (1) sweep รุ่น Otsu-on-clean มองไม่เห็นเศษ (blocks บนภาพคลีน conf ต่ำ + mask head ตัน) → เปลี่ยนเป็น **diff-based**: (|clean−source|≤6) ∧ (source<120) ∧ component≥40px ∧ ~protected ∧ ใน region rect(+pad 24) — ไม่พึ่งโมเดลเลย (2) `LetterboxTransform` ไม่ได้ import → NameError กลืนเงียบอีกครั้ง
- **⚠️ เวอร์ชัน client เดิม (raw extractGlyphInk mask) ทำลายภาพ:** ตัวอย่าง b3 — mask ไปคลุม**พื้นในลูกโป่งสะอาด** แล้ว LaMa เติม tone ใส่ (ยืนยันด้วย crop before/mask/after) — **ผู้ใช้ควร re-clean/re-translate หน้าที่เคยรันผ่านเวอร์ชันนั้น** เพื่อสร้างใหม่จากต้นฉบับ; ตัววัด edge-density ก็เลิกใช้ (โกหกทั้งสองทาง) — เหลือ diff-based metric อย่างเดียว
- **ผลหลัง sweep v2 (หน้า 2):** 40 ก้อน/20,051 px → **18 ก้อน/2,999 px (−85%)**, job รวม 8.2 วิ; เหลือ 3k px = เคส LaMa-hard (ประเภท B — งานต่อยอด)
- **ต่อยอด:** client second-pass ยังมีค่าสำหรับข้อความนอก region rects (ที่ server sweep ไม่คลุม) — เปลี่ยน mask เป็น diff-based แล้ว (buildResidueMask v2: clean vs source luma + component filter) + cleanupResidues ดึง source luma จาก pageUrl เอง
- **สภาพ deploy:** OCR sweep v2 + web client v2 rebuild/restart แล้ว; ตรวจ restart ผ่าน service-ownership (บทเรียน $pid read-only ของ PowerShell — ใช้ $procId)
- **Commit status:** งาน v2 ทั้งหมด **ยังไม่ commit รอ com push** (รวมของค้างเดิมทุกชุด)

## สลับ launcher เป็น production mode + แก้ venv พังจากการย้าย + Defender exclusion — 2026-11-01

- **ที่มา:** user รายงาน "ใช้งานแล้วช้ามาก" หลังรีบูตเครื่อง (uptime แค่ 3 นาทีตอนเช็ก) — วินิจฉัยซ้อน 3 ชั้น: (1) `SuperK-Launcher.vbs` รัน `npm run dev` = Turbopack compile สดทีละ route (2) หลังรีบูต Defender สแกน node_modules ใหม่ทั้งกอง (3) **ไม่เคยมี production build เลย** (.next มีแค่โฟลเดอร์ dev)
- **แก้ทั้ง 4 จุด (ผู้ใช้เลือกผ่าน AskUserQuestion):** (1) `npm run build` สำเร็จ — compile 19.9s + TS check ผ่าน + sync standalone 182 MB (2) **เขียน `SuperK-Launcher.vbs` ใหม่ให้ delegate ไป `scripts/start-production.ps1`** (build-if-stale เอง + รอ health + เปิด browser; dev mode ยังสั่ง `npm run dev` เองได้ตามเดิม) (3) **แก้ `start-production.ps1` (user WIP) จุดเดียว: สลับลำดับให้ใช้ `.venv` ก่อน `venv`** — สาเหตุ: venv เก่า (Python 3.11.15) ถูกสร้างบน path C:\Users\PC\Downloads\... เดิมแล้วถูก robocopy ย้ายมา F: → venv ไม่รองรับการย้าย (exe shim ฝัง absolute path เก่าซึ่งโฟลเดอร์ถูกลบไปแล้ว) → uvicorn ตายทันทีแบบเงียบ (ocr-error.log ว่างเปล่า), ส่วน `.venv` = Python 3.12.14 สร้างที่ F: โดยตรง deps ครบ (uvicorn 0.51.0 / numpy 2.5.1 / torch 2.13.0+cpu — ทดสอบ import ผ่าน) (4) **Defender exclusion** `F:\Projects\manga-translator` + `F:\manga-cache` (ผู้ใช้อนุมัติ + กด UAC เอง — ตรวจผ่าน Get-MpPreference)
- **ผลวัดจริงหลังแก้:** หน้าเว็บ `/` HTTP 200 ที่ **~3 ms** (ครั้งแรก cold ก็ 3.9 ms), OCR `/health` 200 ที่ ~3 ms `{"status":"ok"}` — services รันค้างไว้ให้ผู้ใช้ทดสอบต่อ
- **ค้าง/เสนอต่อ:** (1) ลบ `ocr-service/venv` เก่าที่พัง (Python 3.11 + shim เสีย — เสนอผู้ใช้แล้ว ยังไม่ลบ) (2) โฟลเดอร์เปล่า `C:\Users\PC\Downloads\manga-translator` ยังลบไม่ได้เพราะ session ถือ cwd — ลบได้หลัง session จบ (3) Fast Startup reduced ยังไม่ได้ทำ
- **Commit status:** `SuperK-Launcher.vbs` (tracked) แก้แล้วยังไม่ commit; `start-production.ps1` = user WIP (ห้าม stage ตามกฎเดิม) — ไม่มีการ push ใด ๆ

### ต่อ: popup "A SuperK service exited during startup" ที่ผู้ใช้ถ่ายส่ง — 2026-11-01

- ข้อความใน popup ตรงกับ **throw ของรอบแรก 18:42 (venv เก่าพัง)** เป๊ะ — popup ค้างรอกด OK บนจอ; ผู้ใช้กดปิดแล้วทั้งหมด
- run ที่ 18:49:50 (PID 2920) สร้างซ้ำไม่ได้ด้วยสถานะปัจจุบัน — ทดสอบ launcher จริง 2 รอบ (ดักทุก 1 วิ นาน 25 วิ): ผ่านหมด, service แข็งแรงต่อเนื่อง (frontend 200 @ 2.4 ms, OCR ok) — สรุปเบื้องต้น = เหตุชั่วคราวช่วงเครื่องเพิ่งบูต หรือคลิกชนกันเอง; **คำแนะนำผู้ใช้: เจอ popup → กด OK → ดับเบิลคลิก launcher ใหม่ได้ปลอดภัย (idempotent)**
- **บทเรียนวินิจฉัย:** การเช็ก process ด้วย `CommandLine -like "*start-production*"` **self-match กับคำสั่งเช็กเอง** → ต้องประกอบ marker ตอน runtime (`'start-produ'+'ction'`) หรือ filter ด้วย -File จริง ๆ — PID "2920" รอบแรกที่รายงานไปมาจากการเช็กถูกต้อง (CreationDate 18:49:50 ไม่ใช่ self-match) แต่รอบทดสอบแรกของผม (PID 11140/16904) เป็น self-match หลอก
- สาเหตุต้นทางของทั้งหมด: venv เก่า `ocr-service\venv` (Python 3.11, สร้างบน C: เดิม) — **ผู้ใช้อนุมัติลบ 2026-11-01: ตรวจแล้วไม่มี executable ใดรันจากโฟลเดอร์นี้ → ลบแล้ว (+295 MB), `.venv` (3.12.14) คงเดิมใช้งานปกติ, service ทั้งคู่ยังแข็งแรง**

### ต่อ: ทดสอบงานจริง — ZIP 680284 (Blue Archive, ต้นฉบับจีน) — 2026-11-01 ✅ ผ่าน

- ไฟล์: `Downloads\nhentai-680284 - [Ajimu Satori] Muremure Rinsen Rio (Blue Archive) [Chinese].zip` (17 หน้า) — แตก 3 หน้าทดสอบ (1.webp/8.jpg/15.webp) ที่ `F:\manga-cache\temp\realtest-680284`, สคริปต์ที่ `F:\manga-cache\temp\superk-realtest{,2,3}.mjs`
- **OCR 3/3 สำเร็จ:** หน้า 1 = 16 regions (cold 111.1s รวมโหลดโมเดลครั้งแรกหลังรีบูต), หน้า 8 = 1 region (route artwork, page_role ui), หน้า 15 = 4 regions (โดน protect/preserve) — หลังโมเดลโหลดแล้ว 2.9–12.1 วิ/หน้า
- **แปลจริงผ่าน /api/translate (production server, server key pool):** หน้า 1 = **16 bubbles, t-field 279 ตัวอักษรไทยล้วน cjk=0 kana=0 latin=0, attempt=1, 3.9 วิ** — **Chinese echo guard ผ่านงานจริงแล้ว** (original_text จีนถูกอ่านครบ `只是打開一點點的話…` → `t` ไทยสมบูรณ์ `ถ้าเปิดแค่หน่อยเดียว…`, はぁ… → ฮ่า...); หน้า 8/15 = 0 bubbles — สอดคล้องกับ OCR ฝั่งตัวเอง (artwork/protected) = น่าจะหน้าภาพ/SFX, ให้ผู้ใช้ตาตรวจเอง
- **โมเดลที่รับงาน = gemini-3.5-flash-lite ผ่าน attempt แรก** — ก่อนหน้านี้ flash-lite เคย echo จีนจนโดน rotate; หลัง prompt + validateSuccess ใหม่ผ่านสวยและเร็ว 1.8–3.9 วิ/หน้า
- หมายเหตุรูปแบบตอบ: `/api/translate` คืน `{text, meta}` โดย `text` = JSON string ของ `{bubbles:[…]}` (frontend parse เอง) — สคริปต์ทดสอบต้อง JSON.parse ชั้นในก่อนนับ; `meta.model/attemptCount/elapsedMs` ใช้ตรวจได้
- ค้าง: ผู้ใช้ import ZIP เต็มใน UI แล้วตรวจหน้า 8/15 ตา + ทดลอง export; ยังไม่ commit อะไรเพิ่มในรอบนี้ (แก้แค่ SuperK-Launcher.vbs รอ com push)

### ต่อ: แปลทั้งเล่ม 17 หน้า + รายงานภาพ — 2026-11-01

- ผู้ใช้ขอ "แปลทุกหน้า + ดูผลลัพธ์" — แตก ZIP ครบ 17 หน้า (`F:\manga-cache\temp\realtest-680284`) + PIL ทำ preview JPEG 400px/q55, แปลครบผ่าน `/api/translate` (production, flash-lite, เฉลี่ย ~10 วิ/หน้า)
- **ผล: หน้า 1–7 = บทสนทนาจริง ได้ 46 bubbles รวม, t-field ไม่มีจีน/คานะเลย (echo guard ผ่านทั้งเล่ม); หน้า 8–17 = `{"bubbles":[]}` ทั้งหมด**
- **พิสูจน์ว่าไม่ใช่บั๊ก:** probe หน้า 9/12 ด้วย `modelPreference=gemini-3.8-flash` → attemptCount=4 fallbackCount=3, 78–108 วิ, ยังตอบว่าง = **Gemini ปฏิเสธทั้ง model chain (content policy) — soft-refuse ผ่าน HTTP 200 ซึ่ง validateSuccess รับเป็น "หน้าไม่มีข้อความ"**; หน้า 16 มีแต่ลายน้ำโฆษณา (tag "extraneous ads" ของเล่ม) ซึ่ง probe แยกจับได้ 2 bubbles แบบไม่คงเส้นคงวา
- ทางเลือกที่แอปออกแบบไว้ = **9router path** (`SUPERK_TRANSLATE_BASE_URL` + `SUPERK_TRANSLATE_API_KEY` ใน .env.local — comment ใน handler บอกเอง "no NSFW block") ยังไม่ได้ตั้งค่าให้ผู้ใช้; ไม่มีการแก้โค้ดรอบนี้
- **รายงานภาพผู้ใช้:** `C:\Users\PC\.zcode\v2\visualizations\8d94d...\manga-translate-results.html` (669 KB, fragment ใต้ลิมิต 1 MB) — tabs 17 หน้า, overlay กล่อง bubble จริง (box=[ymin,xmin,ymax,xmax] สเกล 0–1000 → %), tooltip ข้อความเต็ม, ตารางต้นฉบับ↔ไทยใต้ภาพ, สถานะต่อหน้า (แปลแล้ว/ถูก block/ลายน้ำ) — ตัวสร้าง `F:\manga-cache\temp\superk-report-gen.mjs`
- **แก้ไขหลังผู้ใช้ยืนยัน (ground truth):** หน้า 8–17 **ไม่มีข้อความจริง** → `{"bubbles":[]}` คือคำตอบที่ถูกต้องเป๊ะ ไม่ใช่การถูก block — ข้อสรุป "Gemini content policy" ของผมผิด ถอนแล้วทั้ง memory (nsfw-image-vision-limit) และป้ายในรายงาน (regenerate แล้วเป็น "ยืนยันโดยเจ้าของงาน: หน้านี้ไม่มีข้อความ") — สรุปสุดท้าย: **ระบบตอบถูก 17/17 หน้า** (46 bubbles + ว่างตรง 10 หน้า), echo guard ผ่านทั้งเล่ม
- ข้อสังเกตที่ยังใช้ได้: หน้าเปล่า + flash-lite = 1 attempt ~8 วิ; หน้าเปล่า + 3.8-flash = เสีย 4 attempts/78–108 วิ (empties โดน validation ปัด → หมุนโมเดลเปล่าประโยชน์) — เลือก flash-lite สำหรับเล่มแนวนี้; 9router path ไม่จำเป็นสำหรับเล่มนี้
- **รายงานรอบ 2 (ภาพคลีน):** ผู้ใช้ถาม "ทำไมไม่คลีนข้อความให้" — รอบแรกโชว์แต่ต้นฉบับเพราะทดสอบเฉพาะขั้นแปล; รอบนี้รัน OCR clean จริงหน้า 1–7 (LaMa บน CPU): **ต้นทุนแปรผันตามพื้นที่ข้อความ — 24s (เบา) ถึง 330s (หน้า 4 หนักสุด), หน้า 1 รวมโหลดโมเดล 121.7s** — บทเรียนการทำงาน: poll cap 144s ของ batch แรกสั้นไป → ตัดงานกลางคัน (server ทำต่อเองจนจบ) → แก้ด้วย rescue ด้วย jobId จาก log + cap 15 นาที; CPU delta วัดได้ 13.25s/5s = ทำงานจริงไม่ใช่ deadlock; หน้า 8–17 ใช้ภาพเดิมแทน (ไม่มีข้อความ = คลีนแล้วเหมือนเดิม) — fragment ใหม่ 649 KB
### ต่อ: GPU torch + all-text re-clean — 2026-11-01

- ผู้ใช้ถาม "ทำไมไม่ใช้ GPU / ทำไมยังมีข้อความหลุด" → สองคำตอบ: (1) เครื่องมี **RTX 5050 8GB** แต่ lock resolve torch จาก PyPI = wheel +cpu เสมอ (2) ข้อความหลุด = โหมด `safe` จงใจเว้น region ที่ needs_review ไว้รอ RemnantReviewPanel (หน้า 1: 16 regions = 10 repaired / 3 needs_review / 3 preserved) — โค้ดรองรับ CUDA อยู่แล้ว (jobs.py torch.cuda.is_available)
- **สลับ torch สำเร็จ (ผู้ใช้อนุมัติ):** `uv pip install "torch==2.13.0+cu130" --index-url .../whl/cu130` (cu128 ไม่มีสำหรับ 2.13.0; dry-run ต้องใส่ local version +cu130 ไม่งั้น uv ถือว่า +cpu ที่ลงอยู่ satisfiable) — เห็น RTX 5050, ใช้งานจริง 60-69% util / 4.6-5.3GB VRAM; ต้องหยุด OCR ก่อนสลับ (file lock) แล้ว start-production ใหม่
- **ผลจริงแบบตรงไปตรงมา:** all-text หน้า 1–7 บน GPU = 130–225 วิ/หน้า — เร็วขึ้นจริงเฉพาะหน้าหนัก (330→222s) แต่หน้าเบายัง ~130s = ต้นทุนจมกับ **overhead ต่อ job** (น่าสงสัยว่า reload โมเดลระหว่าง job + ขั้น CPU ฝั่ง mask refine/PNG) — โปรไฟล์ต่อ = opt-in งานหน้า
- **ทางเลือกงาน:** jobs-gpu พัง 2 จุด (p1 fetch failed ตอน server restart พอดี, p2 โดน poll cap 300s) → เก็บตกด้วยการหา jobId จาก `F:\manga-cache\ocr-jobs\jobs\` แล้วยืนยันด้วย **source_hash** match กับ job เดิมของหน้านั้น (b75d6802 ที่เดาแรกผิด — ตัวจริงคือ 4354c0bd)
- รายงานรอบ 3: ภาพคลีน GPU all-text หน้า 1–7 + ไทยวางทับ (635 KB) — regen preview-clean จาก clean-alltext
- ค้างจำ: **reinstall lock จะดัน torch กลับเป็น +cpu** — ต้องรันสลับ cu130 ซ้ำหลัง rebuild venv (บันทึกใน memory แล้ว)

## ย้าย repo Downloads → F:\Projects + ตัดตอนที่มา desktop.ini + เคลียร์ startup — 2026-10-31

- **ที่มา:** สืบอาการ "เปิดโปรแกรมช้าตอนเปิดเครื่องใหม่" → ตัวการคือ (1) ~18 startup apps (game launchers/emulator/3 cloud syncs) (2) **Google Drive File Stream mirror โฟลเดอร์ Downloads** ที่ repo เคยอยู่ — พิสูจน์จาก mirror_sqlite.db + screenshot Preferences (backup 7 โฟลเดอร์ รวม Downloads/J:\) — เขียน desktop.ini ทิ้งทั้ง repo (รอบนี้ 11,399 ไฟล์ + รอบก่อน 1,656 ไฟล์ใน .next/.git) และเคยทำ `npm run dev` พัง (เคส Turbopack RocksDB)
- **ย้าย repo ไป `F:\Projects\manga-translator`:** robocopy /MOVE 6,184 ไฟล์ / 994 MB **FAILED=0** (24 วินาที) — git history + งาน uncommitted ทั้งสองชุด (extractGlyphInk + outsideProtectedAreas) เดินทางครบ (ยืนยันด้วย git status) — ลบ desktop.ini คาสโก้ก่อนย้าย — ลบต้นทางใน Downloads จนว่าง (เหลือโฟลเดอร์เปล่าที่ session ถือ handle อยู่ รอลบหลัง session/reboot)
- **Rebuild ปลายทาง:** `npm ci` 716 packages OK — **ocr-service venv ใหม่บน Python 3.12 (uv)** เพราะ requirements.lock + requirements-lama.lock ถูก pip-compile ด้วย 3.12 และ numpy==2.5.1 ต้องการ ≥3.12 (venv เก่า 3.11 ล้าหลัง lock อยู่แล้ว = drift เดิมของโปรเจกต์); ต้องติดตั้ง **ทั้งสอง lock** (lama lock เป็น superset มี torch 2.13.0 — anime_lama/hybrid_inpainter lazy-import torch; และ `uv sync` อย่างเดียวไม่พอเพราะ pyproject ไม่ประกาศ deps)
- **Smoke test ผ่านทั้งคู่:** frontend :3000 → HTTP 200 ใน ~6 วิ, OCR :8765 `/health` → `{"status":"ok"}` ใน ~12 วิ (เริ่ม uvicorn ด้วย env `SUPERK_CACHE_DIR=F:\manga-cache\...` ตาม run.ps1 เพื่อกัน orphan cache) — **และผ่าน full suite ที่ปลายทาง: pytest 253 passed + 3 skipped (21 วิ), vitest 2,019 passed + 2 skipped / 245 ไฟล์ (134 วิ) — 0 fail ทุกชั้น รวม timing-flake ตัวเดิม**
- **GoogleDriveFS ปิดถาวร** (kill แล้ว + autostart ปิด = ไม่กลับมาเอง); backup ที่เหลือบน Drive (VDOHEN 130 GB / J:\ / SuperK E:\) รอผู้ใช้ตัดสินใจต่อ
- **ค้าง:** reboot (autostart cleanup มีผล), โฟลเดอร์เปล่าเก่าใน Downloads รอลบ, prod standalone build หายไปกับ .next เดิม → ต้อง `npm run build` ก่อนใช้ prod mode (launcher `npm run dev` ใช้ได้ทันที), C: เหลือ 25 GB, Fast Startup reduced ยังไม่ได้ทำ
- **Commit status:** ไม่มีการแก้โค้ดใน repo — ทุกอย่างเป็น system-level; งาน uncommitted เดิมยังอยู่ครบรอผู้ใช้ทดสอบและอนุมัติ commit ตามแผนเดิม

### ต่อ (วันเดียวกัน): อัปเกรดตัวตรวจ mask ทั้งสองฝั่ง — เคสตัวหนังสือสีบนพื้นเข้ม (UNCOMMITTED)

- **อาการ:** ฟอง "DO I LOOK LIKE..." (ตัวม่วงบนพื้นเขียวเข้ม) — AI Mask ใน MaskEditor จับได้ 638 px (0.81%); ระบบหลักฝั่ง server ก็จับน้อยตั้งแต่แรกเหมือนกัน
- **สาเหตุ client** (`lib/cleaning/maskUtils.ts`): `extractGlyphInk` ใช้ threshold ตายตัว 155/200 — ม่วง (luma ~123) กับพื้นเข้ม (~50) ต่างถูกนับเป็น "ดำ" ทั้งคู่ → ก้อนเดียว → โดนตัวกรอง "ก้อนยักษ์ ≥35%" ทิ้ง เหลือแต่จุดไฮไลต์
- **แก้ client:** Otsu threshold ต่อ crop + border rule (คลาสที่ครอบขอบ crop = พื้น) + chroma fallback (ต่างสีแต่ luma ใกล้กัน) — TDD: เทสแดง 3 ตัวก่อน (ม่วงบนเข้ม / สีต่าง-luma / dense 67%) แล้วแก้, พบและแก้บั๊ก **Otsu plateau** (variance คงที่ตลอดช่วงระหว่างคลาส → threshold ตกบนค่าคลาสเอง + `<` เข้ม → คลาสว่าง; แก้เป็น `<=`) — vitest maskUtils 13/13, tsc 0, eslint 0, **full vitest 2,023+1skip**
- **สาเหตุ server** (`ocr-service/app/mask_refiner.py`): seed จาก probability map ตัดที่ 0.35 ตายตัว — ข้อความสไตล์ soft-contrast มักพีค 0.15–0.30 → seed โหรงเหรง → LaMa ลบน้อย
- **แก้ server (user เลือก Otsu + full-rect fallback):** (1) `_adaptive_seed_threshold` — Otsu บน probability ใน envelope, ใช้เมื่อมวลข้อความพีคต่ำกว่า 0.35 เท่านั้น (floor 0.15, separation ≥0.08, strong-contrast ได้ mask เดิมเป๊ะ — assert array equal) (2) `_rescue_low_coverage_regions` — evidence region ที่ text_supported แต่ mask ครอบคลุม <1% → fill ทั้ง rect โดย clip ด้วย envelope + protected edges — TDD เทสแดง 2 ตัวก่อน → pytest **256+3skip** (ไม่มี regression ทั้ง suite), ruff clean
- **สถานะ:** OCR backend รีสตาร์ทด้วยโค้ดใหม่ (/health 200) — งาน uncommitted ตอนนี้ 3 ชุด: extractGlyphInk + outsideProtectedAreas + mask-smartness (รอผู้ใช้ทดสอบ → commit ตามอนุมัติ) — **อัปเดตท้ายวัน: ทั้ง 3 ชุดถูก commit (c180dc8 / e120a70 / 3812366) และ push ครบ (origin/main 13 commits)**

### ต่อ: ย้ายโปรเจกอื่นออกจาก Drive scope — 2026-10-31 (user เลือกย้ายทั้งหมดผ่าน AskUserQuestion)

- **PCSpec** (Downloads, git+npm): ย้ายแล้วพบว่า `F:\Projects\PCSpec` **มีสำเนาเก่าจาก 2026-08-29 อยู่แล้ว** → robocopy กลายเป็น merge: copied 15,103 ไฟล์/357 MB (ต่างกัน — ฝั่ง Downloads ใหม่กว่าชนะ), skipped 71,646 ไฟล์/1.86 GB (identical — ค้างที่ต้นทาง ไม่ถูกลบ เพราะ robocopy /MOVE ไม่ลบไฟล์ที่ skip), Extras 12,313 ไฟล์/57 MB ฝั่ง F: ไม่โดนแตะ (รวม PCSpec.zip) — ยืนยันด้วย robocopy /L รอบสอง: **Copied=0 / Mismatch=0 / FAILED=0** = ต้นทางซ้ำซ้อนเต็ม → ลบต้นทาง (รวม node_modules) ปลอดภัย; git state ปลายทางตรงก่อนย้ายเป๊ะ (3 M chatbot files + ?? เดิม, HEAD bba9cc1a, ahead 2/behind 16); npm ci + node-backend postinstall รันปลายทาง
- **Codex** (Documents, git+npm เล็ก): ย้ายสำเร็จ 43 ไฟล์, ต้นทางหาย
- **EP1_AutoRender** (Downloads, 425 MB เครื่องมือ render นิยาย): ย้ายสำเร็จ 98 ไฟล์, ต้นทางหาย
- **กลุ่มอ้างอิง** → `F:\Projects\_reference\`: Study_Frontend_Projects, GPT API, skill-ai (632 MB) — ย้ายสำเร็จทั้งหมด ต้นทางหาย (บทเรียน: robocopy loop ครั้งแรกล้มเหลวเงียบๆ เพราะ grep กลืน error — รันซ้ำด้วย output เต็มจึงเห็น)
- **desktop.ini กวาดเพิ่ม 3,741 ไฟล์** จากต้นไม้ที่ย้ายมา (เหลือ 0 ทุกที่) — สแกนรอบสอง (Desktop/home root/ดิสก์อื่น/ลึก 3 ชั้น) เจอ **video-translator-app** (Downloads — Next.js, git synced กับ origin, งาน uncommitted 5 ไฟล์: page.tsx/audioExtractor/geminiClient/geminiVideoService/translationPipeline) — ย้ายสำเร็จ 459 ไฟล์/1.97 MB + npm ci + git ตรงเดิม + ลบต้นทาง (เหลือแค่ node_modules/.next ที่ตั้งใจไม่ขน) — desktop.ini กวาดเพิ่ม, ต้นทางหายสนิท
- **โปรเจกที่เหลืออยู่นอก scope โดยเลือกไม่ย้าย** (user ตอบเลือกเฉพาะ video-translator-app): C:\Users\PC\Developer\video-use, Desktop\Acheron, D:\Open Design, D:\Vibe Video, E:\dmde — ทั้งหมดอยู่**นอก** Drive backup scope — ผู้ใช้ทราบและเลือกไว้แล้ว — **ต่อมา user ขอย้าย Downloads\OpenCode เพิ่ม → F:\Projects\OpenCode** (206 ไฟล์, ไม่มี git/deps, desktop.ini กวาด, ต้นทางหาย) — **และ Documents\antigravity → F:\Projects\antigravity** (30 ไฟล์, git local-only 2 ตัว: goofy-faraday/modest-lavoisier — ตัวสุดท้ายใน scope Drive, ต้นทางหาย, desktop.ini = 0) — **สรุป: ไม่มีโปรเจก dev เหลือใน scope ของ Google Drive backup แล้วทั้งเครื่อง**

### ต่อ: จัดโฮมรูท C:\Users\PC — 2026-10-31 (user เลือก 3 อย่างผ่าน AskUserQuestion)

- **สำรวจโฮมรูททั้งหมด:** dot-dirs ~40 ตัว = tool configs ล้วน (สแกน .git ซ่อน — ไม่มี repo); โฮมรูทไม่อยู่ใน scope Drive backup → ไม่เร่งด่วน
- **ย้าย vtranslate** (โปรเจก Python — OpenCode มีแค่สำเนา) → F:\Projects\vtranslate (33 ไฟล์, ต้นทางหาย)
- **ย้าย win-ocr-temp** (เวิร์กสเปนทดลอง Windows OCR) → F:\Projects\_reference\win-ocr-temp (38 ไฟล์, ต้นทางหาย)
- **รวมข้อมูล PCSpec** → F:\Projects\PCSpec-data (19 ไฟล์: Advice_Scraper.py, catalog_instructions.md, CSV ทั้ง `_all`/`_50` ทุกหมวด): ย้ายเนื้อหา C:\Users\PC\PCSpec ทั้งโฟลเดอร์ (10 ไฟล์ — dir หาย) + โฮมรูท: ย้าย `_50`/`cpu_list` 9 ไฟล์ + **ลบซ้ำ `_all.csv` 8 ไฟล์ (cmp ยืนยัน identical กับที่ย้ายไปแล้วทุกตัว)** — โฮมรูทเหลือ 0 csv
- **ไม่แตะ** (user ไม่ได้เลือก): `.git_user_backup\` (สำเนา .git ของโปรเจก Streamlit ไม่ระบุชื่อ — มี index.lock ค้าง), สคริปต์ระบบที่โฮมรูท (scan_c.ps1, install.ps1, quality-gate.sh, yt_fetch.py, yt_slice.py, map_chunks.py, sub*.srt, transcript_full.json, rclone logs, ไฟล์ `nul`, `.tmp.driveupload` ใน Downloads)

### ต่อ: จัดไฟล์หลวมที่โฮมรูท — 2026-10-31 (user เลือกครบ 4 กลุ่มผ่าน AskUserQuestion)

- **สคริปต์บำรุงรักษา 22 ไฟล์** (check_*.ps1 ×15, delete_*.ps1 ×2, find_processes, scan_c, install, quality-gate.sh, extract_part1.py) → F:\Projects\_reference\maintenance-scripts
- **งานซับ/YT 8 ไฟล์:** sub.srt, sub2.srt, transcript_full.json, chunk3.txt, yt_fetch.py, yt_slice.py, map_chunks.py → F:\Projects\OpenCode; computer-100-articles.html ("คอม 100 เรื่อง") → F:\Projects\Docs\Content
- **scratch เว็บ 2 ไฟล์** (Untitled-1.html, css.css) → F:\Projects\_reference\scratch
- **ลบ junk 8 ไฟล์:** mumu_boot.txt, rclone_*.log ×3, drive_names_report.json, -1.14/-1.18-windows.xml (ลบต้องใช้ `rm -f -- "./-1.14..."` เพราะ rm ตีเป็น option), nul (Windows reserved name)
- **ไม่แตะ:** NTUSER.DAT*, .gitconfig, .boto, .claude.json, .node_repl_history, skills-lock.json, .git_user_backup
- **ค้าง:** compact_log.txt (log ตัวเดียวที่ไม่ได้อยู่ในลิสต์อนุมัติ — ลบได้เมื่อ user ยืนยัน) — โฮมรูทเหลือแค่ config/ระบบล้วน

### ต่อ: จัดระเบียบ Documents — 2026-10-31 (user เลือก "จัดกลุ่มใน Documents")

- **หลักการ:** app-data ทุกตัวไม่แตะ (Rockstar/Adobe/My Games/เกมทุกตัว/My Pictures-Videos-Music/MuMu/Steam Cloud/RPGXP/XuanZhi9/Arduino sketchbook/WindowsPowerShell/Zoom/Notes)
- **สร้าง `Documents\Docs\`:** `SuperK-Plans\` (14 ไฟล์ — superk-*.md + SuperK-OneOCR/PaddleOCR Plan+Summary + Plans\superk-improvement-plan, Plans\ โฟลเดอร์หาย), `Study\` (English_Practice + AI-Agent-Academy-Tips + Database-Design-Course + GeniusHub-Resources + บทที่ 3.docx + แบบฝึกหัด บทที่ 1.docx/.pdf), `Content\` (YT-Shorts 2 ไฟล์ + transcript.xlsx), `Misc\` (free-tier-tools, แผนงาน_Hermes)
- **ย้ายข้ามไป F:\Projects\PCSpec-data:** forgelabs-pc-builder.drawio + .bkp (diagram ของโปรเจก PCSpec)
- **ลบโฟลเดอร์ว่าง:** New OpenCode Project, temp
- **ค้างที่ root ให้ผู้ใช้เลือกเอง:** ~~Orange.blend/.blend1, Roblox_*.mp4, .RData/.Rhistory~~ **ย้าย/ลบครบแล้วตามที่ user สั่ง "ย้ายไปทั้งหมด"**: Roblox mp4 ×2 → My Videos, Orange.blend/.blend1 → My Videos\3D, .RData/.Rhistory ลบ — **root ของ Documents ตอนนี้เหลือแค่ app-data folders ล้วน** — **ต่อมา user สั่งย้าย Docs ทั้งก้อน → F:\Projects\Docs** (27 ไฟล์ 4 หมวด ย้ายสำเร็จ ต้นทางหาย) — Documents เหลือเฉพาะ app-data ล้วน

### ต่อ: รีวิวข้อเสนอ 4 ข้อ (จาก session อื่น) + Export progress bar + เคลียร์ C — 2026-10-31

- **รีวิว (user ส่งลิสต์มาจาก session อื่น):** (1) ❌ ลด ADAPTIVE_MIN_SEPARATION 0.08→0.006 — วิเคราะห์ผิดตัวแปร: โค้ดเทียบ mean gap (mean_high - mean_low) ไม่ใช่ Otsu variance (gap 0.25 ผ่าน 0.08 สบาย ไม่มีการดีดกลับ); 0.006 = รับ noise; เคส contrast ต่ำมี _rescue_low_coverage_regions รองร้อยแล้ว (2) ✅ ฟีเจอร์ RTL reading + export progress = ของจริง น่าทำ (3) ❌ lint "eslint"→"eslint ." — ทดสอบแล้ว bare npm run lint ทำงานสมบูรณ์ (ESLint 9 flat config lint cwd เอง), 0 errors/72 warnings ตรง baseline (4) ❌ NEXT_TURBOPACK_PERSISTENCE **ไม่มีอยู่จริง** ใน Next 16.3.6 (grep ทั้ง docs+dist) — knob จริงคือ config `turbopackFileSystemCacheForDev: false` (อยู่ใน config-schema.js) ใช้ได้ผ่าน `nextFactory({dev:true, dir, conf})` ใน nextServerChild.mjs — แต่ suite เขียวหมดบน Node 26.0.0 ไม่มีอาการ จดไว้ไม่แก้
- **Export progress bar (user เลือกทำตัวนี้ก่อน) — UNCOMMITTED:** state `exportRenderProgress {completed,total}` ใน useExportOrchestrator + นับในลูป batch ทั้ง 4 (zip/cbz :1049, pdf :975, strip :797, layered :766 — นับเฉพาะหน้า non-excluded) → ส่งผ่าน useWorkspaceController → WorkspaceHeaderHost แสดง "กำลังสร้างภาพหน้า X/Y…" ข้างปุ่ม export เมื่อ isZipping && total>1 (aria-live) — ไม่แตะ 7 จุด finally (UI gate ด้วย isZipping พร้อมกัน) — tsc 0 / eslint 0 / เทสเป้าหมาย 10/10 — RTL reading ยังค้างเป็น feature ถัดไป (ควรมี spec ก่อน)
- **ทดสอบ progress bar แบบ live ผ่าน IAB (สำเร็จ):** สำรองงานจริงของผู้ใช้ (1 หน้า "storage_view_test.png") ลง IndexedDB key `zcode_test_backup_latest_session` ก่อน → ฉีดเซสชันสังเคราะห์ 12 หน้า → export ZIP → **จับข้อความ "กำลังสร้างภาพหน้า 7/12…" กลางไฟล์** = นับต่อหน้าจริงไม่ค้าง; export จบสมบูรณ์; export รอบสองเร็วมากจาก render cache (ข้อความแฟลชสั้น — จุดแข็งของ progress bar อยู่ที่ first export ของเล่มใหม่) — **คืนค่างานเดิมผู้ใช้เรียบร้อย ยืนยันจาก IndexedDB (1 หน้า, backup key ลบ)** — บทเรียน automation: menuitem "ZIP" ซ้ำ 3 ตัวใน DOM (desktop+mobile) → ต้อง dom_cua.get_visible_dom เอา node ที่ inViewport; exporter รอบสองใช้ render cache ทำให้ progress แฟลชเร็ว

### ต่อ: บั๊ก "กดใช้ไม่ได้" (Inspector) — 2026-10-31 ดึก (UNCOMMITTED)

- **อาการ:** กดปุ่ม T+ (เพิ่มข้อความ) → bubble เข้า state (เลเยอร์สลับ Translated) แต่**ไม่แสดงบนผืนผ้าใบ** → Inspector แก้อะไรก็ไม่เห็นผล
- **สาเหตุ:** effect วาด overlay ใน useTranslation.ts (~:695) ใช้ `applyTranslationOverlay` แต่ **deps ไม่มี `activeBubbles`** → เพิ่ม bubble แล้ว effect ไม่ re-run; bubble โผล่เฉพาะตอนสลับหน้า (currentPage เปลี่ยน = effect ยิงใหม่) — พิสูจน์ด้วย automation: ก่อนสลับหน้า `[data-bubble-id]`=0, หลังสลับกลับ=1
- **แก้:** เพิ่ม `activeBubbles` ลง deps ของ effect นั้น (บรรทัดเดียว) — bubble แสดงทันทีที่กด T+, Inspector แก้ขนาดแล้วกล่องโตจริง (ทดสอบ live ผ่าน IAB ครบ: สร้าง → เลือก → ขยาด 24→26 เห็นผล)
- **ผลข้างเคียงที่ต้องรู้:** session เดิมของผู้ใช้ (1 หน้า "storage_view_test.png") รูปต้นฉบับหายจาก asset store อยู่แล้วก่อนการทดสอบ (asset ref ตาย — session นั้นมีแค่รูป ไม่มีข้อมูลแปล 375 bytes) — ตอนนี้ session ใน IAB = เซสชัน QA 4 หน้า + bubble ทดสอบ 2 ตัว (user กด Clear เองได้)
- **Gates:** tsc 0 / eslint 0 errors (4 warnings เดิม) / tests/translation ผ่าน — full suite รอยืนยัน — **UNCOMMITTED รวมกับ export progress bar**

### ต่อ: งานจริงของผู้ใช้ = มังงะจีน → Gemini echo จีนกลับมา — 2026-11-01 เช้า (UNCOMMITTED: prompt fix)

- **อาการจริง:** งานจริง 7 หน้าเป็น**มังงะจีน** (原來如此 ฯลฯ) — แปลทั้งเล่มแล้ว Gemini ตอบ**จีนตัวย่อกลับมา** (ไม่ได้แปล) → G01 script guard flag 6 จุด (จุดค้าง, ปุ่มยืนยันถูกบล็อกตามดีไซน์) — "แปลไม่ได้ ปุ่มใช้ไม่ได้"
- **สาเหตุ:** `buildTranslationPrompt` (src/app/api/translate/handler.ts:100) ห้าม kana/kanji/Cyrillic/Hangul/Latin แต่**ไม่ได้ห้ามตัวจีน explicitly** + ไม่มีคำสั่ง "ต้นฉบับอาจเป็นจีนก็ต้องแปลเป็นไทย ห้าม echo" — Gemini จึง echo ต้นฉบับจีน
- **แก้:** เพิ่มใน thaiTargetDirective: ห้ามตัวจีน (simplified/traditional พร้อมตัวอย่าง 原来/這是/行為/這裡) + "The source page may itself be written in Chinese — never copy, echo, or transliterate it back as Chinese"
- **การ validate:** ฉีดหน้า canvas ตัวจีนจำลอง → PaddleOCR **ไม่จับ**ตัวจีนที่วาด (bubble ว่าง t="") = ข้อจำกัดของหน้าปลอม ไม่ใช่บั๊ก — validation ที่แท้จริง = ผู้ใช้กด "แปลหน้านี้ใหม่"/แปลทั้งเล่ม ในงานจริงหลัง refresh (prompt ใหม่ถูกใช้ทันที ไม่ต้อง restart เซิร์ฟเวอร์)
- **ทดสอบ live อื่นๆ รอบนี้ (ผ่านหมด):** translate-all จริง 4 หน้า QA — progress ใหม่เดินครบ ("กำลังคลีนหน้า 2/4 (33%)" → "กำลังแปลหน้า 3/4 (67%)" + ⏱ ต่อหน้า/รวม + เตรียมล่วงหน้า), Gemini ช้า 58s = latency ผู้ให้บริการไม่ใช่ค้าง, Auto-Retry ตอน OCR ไม่เจอข้อความทำงานเอง
- **ตรวจ API ตรงๆ (เผิญจริง):** เรียก /api/translate ตรงด้วยหน้าจีน + prompt ใหม่ → model = **gemini-3.5-flash-lite** (Auto routing เลือกตัวเบา) ตอบ **bubbles ว่าง** (validateSuccess เก่าผ่านเพราะเช็คแค่ Array.isArray) → **แก้ validateSuccess (handler.ts:420):** (1) bubble ทั้งหมดมี t ว่าง → reject → rotate โมเดลถัดไป (2) target ไทย + คำแปล CJK > Thai (echo จีน) → reject → rotate — "ไม่พบข้อความ" (bubbles=[]) ยังผ่านตามเดิม — รอบทดสอบหลังแก้: 504 เพราะหน้าจีนจำลอง (ตัวอักษรแนวตั้งวาดเอง) ไม่ผ่านโมเดลไหนเลย = ข้อจำกัดหน้าปลอม ไม่ใช่ regression — validation ใหม่ต้อง validate ด้วยหน้าจริงของผู้ใช้
- **สถานะ uncommitted สะสม:** export progress bar + inspector fix (activeBubbles deps) + prompt fix จีน + validateSuccess echo/empty guard — **COMMITTED+PUSHED แล้ว (7a633a8 รวม prompt+echo guard)**; ถ้ายัง echo → ขั้นถัดไป: text-mode two-pass fallback ฝั่ง server

### ต่อ: บั๊ก "เครื่องมือแก้ไขข้อความใช้ไม่ได้" — ตัวการตัวจริง — 2026-11-01 (UNCOMMITTED)

- **Reproduce สำเร็จด้วย automation:** กดปุ่ม "ตัวหนา" ใน Inspector → `Timeout: covered by <div data-testid="remnant-review-findings" class="fixed right-3 z-40 max-w-[420px]">` — **RemnantReviewPanel (แผงตรวจจุดค้าง fixed ขวา z-40) ทับปุ่ม Inspector ทั้งแผง** = กดอะไรก็โดนแผงตรวจกินคลิก (ตรงกับ finding เดิม "RemnantReviewPanel overlaps ยืนยัน button")
- **แก้:** RemnantReviewPanel เพิ่ม effect ฟัง event `superk:bubble-selected` (มีอยู่แล้วในระบบ — CanvasHost ฟังอยู่แล้ว) → มี detail (เลือกกล่อง) → `setIsCollapsed(true)` อัตโนมัติ — แผงย่อเป็น pill "จุดรอตรวจ N จุด" กดกลับเพื่อกางได้
- **ยืนยัน live:** เลือกกล่อง → แผงย่อเอง (เหลือ pill) → ปุ่ม Inspector คลิกผ่าน (ไม่มี covered-by timeout อีก)
- **หมายเหตุ:** ผู้ใช้ใช้งานผ่าน IAB ที่โค้ดใหม่ — อาการ "ใช้ไม่ได้" ที่เหลือหลัง fix นี้ให้เก็บ click-sequence แนบมาด้วย (automation ตรวจ bold ได้ยากเพราะ style อยู่ใน overlay canvas)
- **Gates:** tsc 0 / eslint 0 errors / tests workspace+cleaning ผ่าน — **COMMITTED+PUSHED (5d42447/eb9ed6a/7a633a8/fb5dfee)** — flaky note: translationOverlayCornerDrag + WorkspacePage stopwatch fail ได้ตอน suite โหลด (pass ตอนรันเดี่ยว) — uncommitted เหลือ 0
- **สถานะ uncommitted สะสม:** export progress bar + inspector fix (activeBubbles deps) + prompt fix จีน — **COMMITTED แล้ว (รวมอยู่ใน 4 commits ด้านบน)** รอผู้ใช้ทดสอบงานจริงต่อ
- **เคลียร์ C (user เลือกเฉพาะ updater caches):** ลบ installer/pending ใน 9 โฟลเดอร์ *-updater ใน AppData\Local (+2.4 GB → ว่าง 33.3 GB) — uv cache 3.1 GB user เลือก**ไม่**ลบ (เผื่อ rebuild venv), CapCut/Brave/electron/Discord ใหญ่แต่เป็น app data ให้จัดผ่านแอปเอง

### ต่อ: ย้าย C:\Users\PC\ZCodeProject — 2026-10-31

- ผู้ใช้ชี้ path มา → ตรวจ: เป็น**โปรเจกจริง** (37 MB, git) = **Google-Drive-File-Viewer** (origin github.com/krgame00/Google-Drive-File-Viewer-, synced กับ origin, untracked เฉพาะ gui-test-screenshots 8 ไฟล์) — ชื่อ ZCodeProject ซ้ำกับโฟลเดอร์ติดตั้งแอป ZCode ที่ F:\Projects\ZCodeProject (ZCode.exe — คนละอย่างกันโดยสิ้นเชิง) → user เลือกชื่อใหม่ **Google-Drive-File-Viewer**
- ย้ายสำเร็จ 1,568 ไฟล์/33 MB (0 FAILED, /L verify สะอาด) → `F:\Projects\Google-Drive-File-Viewer`, git state ตรงเดิม, ลบต้นทางแล้ว, desktop.ini = 0 — เหลือโปรเจกใน scope Drive เท่าเดิม (Documents\antigravity ตัวเดียว)

---

## ⚠️ ข้อจำกัดถาวร: AI อ่านภาพ 18+ ของโปรเจกต์นี้ไม่ได้

ใช่ — ตัวที่ล้มคือ **content filter ฝั่ง provider (GLM) ไม่ใช่บั๊กของโปรเจกต์** เปิดภาพเต็มหน้าจาก job dir (เช่น `F:/manga-cache/ocr-jobs/jobs/*/source.png` เป็นเนื้อหา 18+) ด้วย Read tool แล้ว provider คืน `empty_model_response` (เกิดแล้ว 2 ครั้ง วันที่ 2026-10-29) — retry ไม่ช่วย

วิธีทำงานแทนที่ ZCode ใช้ (บันทึกใน project memory แล้ว ทุก session ต้องใช้วิธีนี้):

1. **วิเคราะห์ mask/ภาพด้วยตัวเลข** — numpy: mask coverage, จุดที่หลุดนอก region, connected-component shape metrics (area, bbox, fill ratio)
2. **ASCII rendering** — threshold crop เป็นกริด `#`/`.` แล้วพิมพ์ทาง terminal (~96 คอลัมน์ สูงครึ่งหนึ่งของสัดส่วนจริง) แถวตัวอักษรและเส้นโค้งอ่านออกเป็นข้อความได้จริง
3. **ตาผู้ใช้เป็น final visual check** เสมอ — AI ไม่กลองดูภาพเต็มหน้าเองเด็ดขาด

เห็นรายละเอียดการใช้จริงได้ที่ [docs/2026-10-30-ink-mask-glyph-filter-fix.md](2026-10-30-ink-mask-glyph-filter-fix.md) หมวด "บทเรียนเสริม"

---

## Fix คำแปลหลุด (แปลได้ไม่ครบ): เชื่อผลตรวจ LLM นอกเขต detector + recovery ใช้ retry prompt — 2026-10-31

### Status: แก้เสร็จ ผ่าน full suite (vitest 2,009) + tsc + eslint 0 errors — **รอผู้ใช้ทดสอบหน้าจริง**

อาการ (รายงานพร้อม screenshot): หน้าแปลแล้วเหลือข้อความอังกฤษไม่ถูกแปล กด "แปลใหม่" หลายรอบก็ผลเหมือนเดิม และขึ้น "⚠️ ยังขาดคำแปล N จุด"

**Root cause (ตรวจจากโค้ด):** pipeline เป็น deterministic ทั้งสาย —

1. เขต "ข้อความอยู่ตรงไหน" ผูกกับ region ที่ detector ฝั่ง clean เจอเท่านั้น (`translationScope()` ใน `lib/cleaning/textAuthorization.ts`)
2. filter หลัง LLM แปล (`hooks/useTranslation.ts` ทั้ง path ปกติและ NSFW-slice) ทิ้ง bubble ที่โมเดลเจอเองถ้าไม่ทับ region ที่ detector เจอ ≥30% แบบเงียบ ๆ
3. recovery pass (`recoverDetectedOmissions`) ก็ทำงานเฉพาะ region ที่ detector เจอด้วย (`findMissingTranslationRegions` วนตาม `scope.allowed`) และส่ง /api/translate แบบปกติ (ไม่มี retry prompt) → region ที่ detector มองข้ามหรือ crop ที่โมเดลอ่านไม่ออก = ไม่มีทางถูกเติม กดแปลซ้ำกี่ครั้งก็เหมือนเดิม

**Fix (แนวทาง "เชื่อผลตรวจของ LLM" ตามที่ผู้ใช้เลือก):**

- เพิ่ม `outsideProtectedAreas()` ใน `textAuthorization.ts` — เชื่อ bubble ที่โมเดลเจอเองแม้นอก `scope.allowed` แต่ **ยังบล็อกโซน `excluded` (preserve/SFX-ignore) ตามเดิม** และต้องเป็น valid box
- filter ทั้ง 2 จุดใน `useTranslation.ts` (path ปกติ + NSFW-slice) กลายเป็น `isSfxBubble || withinTranslationScope || outsideProtectedAreas`
- recovery crop call ส่ง `isRetry: true` → ได้ prompt บังคับมองหาข้อความยาก ๆ (faint/stylized/small) + server หมุน model pool ให้
- เพิ่ม unit test `outsideProtectedAreas` ใน `tests/translation/textAuthorization.test.ts` (รวม 3 tests ในไฟล์)

**ผลตรวจ:** vitest เต็ม **2,009 passed / 0 failed** (98s) · `tsc --noEmit` สะอาด · eslint ไฟล์ที่แก้ 0 errors (warnings เดิม)

**ข้อจำกัดที่ต้องบอกผู้ใช้:** ถ้าข้อความที่หลุดโดน detector จัดเป็น SFX แล้วตั้ง policy "ละเว้น SFX" อยู่ ยังถูกยกเว้นตาม policy อยู่ (by design) — เปลี่ยน SFX policy เป็น "แปล" แล้วแปลใหม่ / แก้ยังไม่ commit รวมกับ ink-mask fix รอผู้ใช้ยืนยันพร้อมกัน

---

## Live browser UI test: fix ink-mask รันจริงในเบราว์เซอร์ (DOM-driven, ไม่ใช้ screenshot) — 2026-10-30

### Status: PASS ทุก flow — fix ใช้งานได้จริงใน UI, console สะอาด

จุดประสงค์: `extractGlyphInk` เป็นโค้ดฝั่ง browser — curl/pytest เทสไม่ถึง (vitest ใช้ canvas mock) จึงเทสผ่าน in-app browser โดยอ่านผลจาก **DOM snapshot/ARIA text ล้วน** (ไม่มีภาพ manga เข้าตา AI — ตามข้อจำกัดถาวรด้านบน) เพราะ IAB อัปโหลดไฟล์ไม่ได้ จึง **สร้างหน้า manga สังเคราะห์ (SFW) ด้วย canvas ในหน้าเว็บ** แล้ว inject ผ่าน file input + DataTransfer: มี bubble ไทยปกติ, แผงดำตัวอักษรขาว (knockout), กล่อง narration, SFX ตัวหนาบนเส้น hatch ทแยง และ line art ตัวละครอย่างง่าย

**ผลตามลำดับ flow จริง (job chain บน F: drive ยืนยันทุก step):**

1. อัปโหลดผ่าน UI → thumbnail ขึ้น, ปุ่ม "คลีนข้อความ" พร้อม
2. กด **"คลีนข้อความ"** → job `f80e1432` (5 regions: 3 clean repaired + 2 needs_review), tab Clean เปิดใช้, **remnant panel ขึ้น "พบจุดสงสัย 3 จุด"** พร้อมปุ่ม 1-click ครบ
3. กด **"คลีนจุดนี้"** บนการ์ด SFX-บน-hatch (x255 y1062, หมึก 6,530px) → chain จริง: confirm-text (`f96272de`: text_confirmed True) → force-clean (`f531142e`: region-5 **repaired**) — client ส่ง glyph mask ถูกต้อง (mask.png ใน rect = 14,818px = dark 6,241px + dilate 2px ตรงตามคำนวณ), ตัวอักษรถูกลบจริง (dark px band ข้อความ 4,508 → 1,960, LaMa reconstruct เส้น hatch กลับมา)
4. กด **"กู้คืนภาพเดิม"** บนการ์ดอื่น (x257 y277) → toast "กู้คืนภาพเดิมเรียบร้อย" + job `af15fdac`: region-2 **status=preserved** ✅
5. **console.error/warn/unhandledrejection = 0 ตัว** ตลอดทุก flow (จับด้วย monkey-patch ก่อนคลิก)
6. **navigator.serviceWorker.getRegistrations() = 0** — PWA self-destruct ทำงานจริงในเบราว์เซอร์

**ข้อสังเกต (ไม่ใช่บั๊ก):** remnant card ไม่ขยับทันทีหลังคลีนสำเร็จ — panel ผูกกับ candidate evidence ของ result เดิม จนกว่าจะ recheck/result revision ใหม่ (UX อาจวดี upgrade ภายหลัง) / ปุ่ม "คลีนจุดนี้" กดซ้ำเมื่อ region ยัง repair ได้เงียบ ๆ (no-op)

**Housekeeping:** ลบหน้าสังเคราะห์ออกจากเวิร์กสเปซแล้ว (กลับสู่สถานะ Drag & Drop ว่าง) — job ทดสอบ UI (5 ตัว) อยู่ใน F: cache ตาม retention sweep ปกติ

---

## Feature: แผง "พื้นที่จัดเก็บ (Storage)" read-only ใน System Logs (poteto-mode Feature playbook) — 2026-10-31

### Status: SHIPPED — 3 commits (8a3337c → ecd3ef2), ผ่านทุก surface

ผู้ใช้ขอ "ให้เห็นทุกอย่าง แบบเก็บแคชไว้ไหน ที่ไหน อย่างไร" — เลือกขอบเขต read-only (ไม่มีปุ่มล้าง)

**ขอบเขต per playbook:** how/architect/interrogate/PR = skip (design ตัดสินแล้วใน plan mode + ไม่ contested + ไม่ขอ push); checkpoint: OCR endpoint เป็น blocking gate → Next route → modal; owner เดียวเพราะ contract เดียวไหล 3 ชั้น

**สิ่งที่สร้าง:**

- `GET /v1/system/storage` (ocr-service/app/api.py): walk job cache (ต่อ job: bytes+mtime), model dirs จาก PADDLE_HOME/TORCH_HOME/HF_HOME + fallback, temp, ตรวจ desktop.ini top-level — + `_dir_stats` helper
- `src/app/api/system/storage/route.ts` (ใหม่): requireLocalRequest guard (origin แปลก = 403 ยืนยันแล้ว), fetch OCR timeout 3s, walk .next/cache+turbopack+dev/standalone+saved_projects, `findDesktopIniFiles` depth-capped, คืน StorageReport
- SystemLogsModal: segment ใหม่ "พื้นที่จัดเก็บ" (HardDrive), การ์ดแบ่งกลุ่ม (OCR cache / โมเดล / build cache / logs / saved_projects / เบราว์เซอร์: storage.estimate + localStorage per-key + RAM blob + ResourceBudget), formatBytes, **amber banner เตือน desktop.ini**

**พิสูจน์แล้วบนของจริง:** pytest 26 passed (test ใหม่รวม), tsc สะอาด, curl ทั้งสอง endpoint ตัวเลขตรงกัน (F: cache 6 jobs / 5.4MB / models present), IAB UI แสดงครบทุกการ์ด — **และ amber warning จับ desktop.ini ได้จากของจริง (Drive FS หยอดซ้ำใน turbopack cache หลังลบเมื่อวาน — ลบให้อีกครั้ง)**, vitest tests/cleaning/ 392 passed

**ปัญหาระหว่างทาง:** poteto-agent โดน provider concurrency limit กลางงาน — เขียนไปได้ ~90% ก่อนหยุด; owner รับช่วงต่อตาม playbook fallback แล้ว fix bug เดียว (`time.time()` บน import ที่เป็น function อยู่แล้ว)

**หมายเหตุ working tree:** พบ modification ที่ไม่ใช่ของ ZCode ค้างอยู่ (hooks/useTranslation.ts, lib/cleaning/textAuthorization.ts, tests/translation/textAuthorization.test.ts — ฟีเจอร์ vision-bubbles/textAuthorization) — ไม่แตะ ไม่รวม commit, ให้เจ้าของงานตัดสินใจเอง; fix ink-mask (maskUtils) ยังค้าง uncommitted เช่นเดิม

---

## Live browser รอบสอง: MaskEditor + Export + Recovery gate + เฉลย outage — 2026-10-30

### Status: MaskEditor/Recovery PASS · Export UI ผ่านเกือบสุด (ขั้นเขียนไฟล์ต้องยืนยันใน Chrome จริง) · เจอ root cause ทำลายบ้าน

**1. เฉลยเหตุ service ดับทั้งคู่ระหว่างวัน:** `npm run dev` พังตอน start ด้วย `Failed to open database ... invalid digit found in string` — **`desktop.ini` ของ Google Drive File Stream หลุดอยู่ใน RocksDB dir ของ Turbopack** (`.next/dev/cache/turbopack/v16.3.6-a758ffcf/`, สร้าง 18:49 วันนี้โดย Explorer/DriveFS, parser ของ Turbopack ตายเพราะชื่อไฟล์ไม่ใช่ตัวเลข) — server ตัวเก่าเปิด DB ก่อนไฟล์เกิดจึงรันได้มาตลอด พอมันตายกลางวัน start ใหม่ไม่ได้เลย วิธีแก้: ลบ desktop.ini ตัวเดียว (ปลอดภัย — metadata ตกแต่งโฟลเดอร์, git-ignore แล้วจาก commit `57072f4`) → start ใหม่ผ่านทันที. **ถ้าเกิดซ้ำ: ลบ desktop.ini ใน `.next/dev/cache/turbopack/<ver>/` แล้ว restart** (Drive FS จะสร้างใหม่ได้เรื่อย ๆ)

**2. MaskEditor UI (DOM-driven, หน้าสังเคราะห์):** เปิด editor → จุด 1-3 + brush/dilation/algorithm picker ครบ → **"⚡ คลีนทันที" = "คลีนจุด #1 เรียบร้อย (2783ms)"** → **"กู้ภาพเดิมทั้งจุด" = สำเร็จ** → console error/warn = **0 ตลอด**

**3. Recovery gate:** reload หน้า → "💾 พบงานแปลค้างไว้ล่าสุด (1 หน้า)" → **"📂 คืนค่างานเดิม" ฟื้น page + layer tab state ถูกต้อง** (หมายเหตุ: locator ที่มี emoji prefix ต้องใช้ regex name)

**4. Export UI:** "ส่งออก" = dropdown menu (รูปภาพหน้านี้ / PDF / Strip / ZIP / CBZ / Layered PSD) → "รูปภาพหน้านี้" → readability scan → **modal "ยืนยันก่อนส่งออก" เปิดจริง** พร้อม 7 ตัวเลือก (อนุมัติหน้านี้ / ส่งออกเป็นต้นฉบับ / ไปที่หน้านี้ / ยกเลิก / ส่งออกแม้มีจุดค้าง / อนุมัติจุดค้างทุกหน้า / ยืนยันทุกหน้าและ Export) — gate บล็อก export ก่อนยืนยัน **ทำงานถูกต้อง**. **ยังเปิดรอย้าว:** ขั้นเขียนไฟล์จริงดักไม่เห็นใน IAB (ไม่มี download event / createObjectURL ถูกเรียก) — เป็นข้อจำกัดของ IAB (File System Access/download manager) มากกว่าบั๊กแอป ต้องยืนยันด้วยการกด export จริง 30 วินาทีใน Chrome ของผู้ใช้

**ข้อสังเกตกระบวนการ:** ปุ่ม "ส่งออก" เป็น dropdown — การคลิก evaluate ตรง ๆ แค่ toggle เมนู (ทำให้รอบก่อนหน้าวุ่นวาย); ต่อไปต้องกดผ่าน menuitem เสมอ

---

## Lifecycle e2e: edge cases + concurrency + retry chain + restore + memory — 2026-10-30

### Status: 27/27 PASS (test artifacts cleaned up)

ต่อจาก batch test — ทดสอบ lifecycle การใช้งานจริงที่ยังไม่เคยคลุม (`e2e_lifecycle.py`):

- **Upload edge cases**: grayscale PNG → succeeded; ภาพ 81MP เกินลิมิต 64MP → 413 ถูกปฏิเสธ
- **Concurrency**: ยิง 5 jobs พร้อมกัน → ทุก job succeeded, job id ไม่ซ้ำ, ไม่มี cross-contamination
- **Retry chain เดินทางครบแบบ mask editor จริง**: confirm-text → force-clean รอบ 1 → force-clean รอบ 2 (mask แก้ใหม่) → force-clean ด้วย alias `flat` → protect (กู้ภาพ) → **re-clean หลัง protect (restored-region reclean)** — ทุกขั้น succeeded
- **clean/crop combos**: dilation=4+extend_hints / feather_blend / cleaner=anime-lama → 200 PNG ทุก combo
- **Restore flow (จำลองปิด-เปิดแอป)**: POST `/v1/jobs/restore` พร้อม 5 assets + regions JSON → 200, job queryable, regions ครบ 25/25
- **Memory lifecycle**: flush-memory → model unloaded → job ใหม่ reload model เอง → succeeded
- **Housekeeping**: ลบ test projects ของ ZCode ครบ (`zcode-lifecycle` 19 + `zcode-e2e` 5 + `zcode-batch` 120 = **144 test jobs**), job ที่ลบแล้ว 404 ถูกต้อง; **ไม่ยิง `/v1/jobs/purge` เพราะกวาด job จริงของผู้ใช้ด้วย**

---

## Real-workload batch test: 74 หน้าจริง + พิสูจน์ glyph filter บน region จริง — 2026-10-30

### Status: 100% SUCCESS (84/84 jobs) + fix ไม่มี regression บนข้อความปกติ

ผู้ใช้ขอ: "ไปทดสอบงานจริงต่อ" — ต่อยอดจาก smoke test รอบก่อนด้วยงานจริงเต็มปริมาณ

**Batch ทั้งเล่มบน pipeline จริง (`:8765`, หน้าจริง `scratch/all_75_pages/`, sequential):**

- **safe mode ครบ 74/74 หน้า succeeded** + **all-text mode 10/10 หน้า succeeded** = 84/84 ใน 225s
- Timing ต่อหน้า: median **2.83s**, p95 3.64s, max 4.85s
- รวม 1,266 regions ใน safe mode: **310 clean / 956 preserved**; 3 หน้า flag `awaiting_review` (พฤติกรรม UX ถูกต้อง — รอผู้ใช้ตัดสินใจ); หน้าที่ region เยอะสุด page_004 (25 regions)
- ไม่มี job failed/timeout/stuck stage เลย — เมตริกอยู่ใน `batch_results.json` (temp)

**พิสูจน์ fix ink-mask บนงานจริง (12 region จาก 12 หน้า, force-clean เทียบ mask เก่า vs กฎใหม่บน parent เดียวกัน):**

- **11/12 region: mask เก่า = ใหม่เป๊ะ (saved 0px)** → กฎ `extractGlyphInk` **ไม่ลดประสิทธิภาพการลบข้อความปกติเลย** (zero regression)
- **page_001 region-15**: mask 33,592 → 11,700px (-65%) — มวลเข้มขนาดใหญ่ (artwork/พื้นหลัง) ถูกกรองทิ้ง, erased จริงลด 8,616 → 7,844 = **ประหยัดเนื้อภาพ 772px ที่เดิมโดน inpaint**
- รวม: mask ลด 26% (84,330 → 62,438px), เนื้อภาพที่รอดเพิ่ม 772px ใน sample นี้

**ข้อสรุป:** fix ที่ยังไม่ commit ปลอดภัยต่องานจริงทั้งเล่ม และทำงานได้จริงกับ region ที่มีมวล artwork ปน — พร้อม commit เมื่อผู้ใช้ยืนยัน

---

## Full-system test sweep (ทุก suite + live services + e2e จริง) — 2026-10-30

### Status: ALL GREEN (0 failures ทุกชั้น)

ผู้ใช้ขอ: "ไปทดสอบระบบตอนนี้หน่อยครับ เอาทุกระบบ พวกระบบย่อยและอย่างอื่นด้วย"

**Automated checks (ผ่านหมด):**

- vitest เต็ม: **244 ไฟล์ passed + 1 skipped = 2,007 tests** (97.8s)
- pytest เต็ม (ocr-service): **252 passed, 3 skipped** (45.7s)
- `tsc --noEmit` สะอาด / `eslint .` เต็ม: **0 errors, 72 warnings** (baseline เดิม, exit 0)

**Live services (จริง):** web `:3000` → 200 + title ถูกต้อง; OCR `:8765` → `/health` ok; model lazy-load ทำงาน (first job → `loaded:true`); `/sw.js` = self-destructing SW by design (PWA disabled policy); `extension/settings` 401 = by design (pairing token guard)

**OCR backend e2e บนหน้าจริง (scratch/all_75_pages) — 23/23 PASS:**

- safe job page_001: 17 regions (4 clean), assets 4 ไฟล์ PNG ถูกต้องขนาด 1280x1808, clean.png decode ได้
- retry chain ครบ: confirm-text → force-clean ด้วย **glyph mask** (เลียนแบบ `extractGlyphInk` ฝั่ง client ใหม่ — ยืนยัน contract กับ fix ที่ยังไม่ commit ใช้ได้กับ server จริง) → ทุก derived job succeeded
- protect ด้วย solid rect → region กลายเป็น `preserved` จริงใน result
- `/v1/clean/crop` fast-path (MaskEditor) → 200 PNG / all-text mode page_003 → succeeded + mode บันทึกถูก
- error handling: non-image → 415, unknown job → 404, unknown cleaner → 422

**Frontend API smoke (ผ่าน :3000):** `/api/system/logs` → `ocrHealthy:true`; proxy `/api/clean/*` allowlist ทำงานถูก (`v1/models/status` 200, path นอก scope ถูกปฏิเสธ); `/api/translate` + `validate-key` + `mask-review` + `translate/models` ตอบ 400 ทุกกรณี body ไม่ถูก (validation path)

**ไม่ทดสอบ (มีเหตุผล):** `/api/system/shutdown` (destructive — งด), translation จริงต้องใช้ Gemini key ผู้ใช้ (ครอบคลุมโดย vitest unit tests), live browser UI pass (รอบ 2026-10-29 เพิ่งทำ; UI flows ครอบคลุมโดย vitest 2,000 tests)

**สถานะ working tree:** fix ink-mask glyph filter (`lib/cleaning/maskUtils.ts` + tests) ยังไม่ commit + เอกสาร `docs/2026-10-30-ink-mask-glyph-filter-fix.md` และไฟล์นี้ — รอผู้ใช้ทดสอบและอนุมัติ commit

---

## Fix: clean จับเส้นตัวละคร (ink mask glyph filter) — 2026-10-29 → 2026-10-30

### Status: FIXED, ยังไม่ commit (รอผู้ใช้ทดสอบในแอป)

ผู้ใช้แจ้ง: กดปุ่ม **Clean** บน remnant review card แล้ว mask ไปจับเส้นตัวละคร (ใช้ job ที่ค้าง `178f83ba81a14f8ea05d1ddf0c519a3f` เป็นตัวอย่างจริง)

**การวินิจฉัย:**

- ตรวจ mask.png ของ job จริง (26,532px): อยู่ใน clean rects 100% (0px หลุดนอก region) → pipeline หลัก `2.3.1-enclosed-backing` ไม่ใช่ตัวร้าย
- ตัวร้ายคือ `createInkMaskBlob` ใน `lib/cleaning/maskUtils.ts` (จาก commit `23e84d5`): (1) threshold luma<155 เท่านั้น แยกตัวอักษรกับเส้นตัวละครไม่ได้ — บน bubble เทา/ดำ ink = ทั้ง crop (region-2: 10,245/11,934px = 86%), (2) fallback ตอนโหลดรูปพลาด = fill ขาวทั้ง rect → ลบหมดเงียบ ๆ

**สิ่งที่แก้ (ที่ `lib/cleaning/maskUtils.ts` + `tests/cleaning/maskUtils.test.ts`):**

- เพิ่ม `extractGlyphInk()` — pure function: polarity detection (knockout = ขาวบนดำ เมื่อ dark ≥60% และ bright ≥12% ของ crop) + connected-component filtering ทิ้ง component ทรงภาพ: มวลใหญ่ ≥35% ของ crop / fill <6% / fill <15% พร้อม span ≥90% หรือยาว ≥4 เท่า / แท่งบางแนว ruler (span แกนหนึ่ง ≥90% หนา ≤25% อีกแกน) — ตัวอักษรแม้ merge เป็นแถวยาวรอดเพราะ fill สูง
- Fallback ทั้งสองจุด (ctx null / catch) เปลี่ยนเป็น mask ว่าง + console.warn — server มี guard `authorized mask is empty` อยู่แล้ว (pipeline.py retry_region) → ล้มเหลวแบบมีเสียง แทนลบภาพเงียบ ๆ

**ผลตรวจ:** tests/cleaning/ ผ่าน 24 ไฟล์ / 392 tests (เพิ่ม 7 ใหม่), `tsc --noEmit` + eslint สะอาด, จำลองกฎใหม่บน crop จริง: region-1 mask 705→0px, region-2 10,245→382px, region-8 473→358px, region-9 3,411→2,815px

**ข้อจำกัด:** เส้นหนาสั้นทรงคล้าย vertical text ยังรอด / crop มืดแยกไม่ได้ → error → ใช้ mask editor / knockout ต้องมี bright ≥12%

**หมายเหตุสำคัญ:** เปิดภาพเต็มหน้า 18+ จาก job dir ด้วย Read tool แล้ว provider คืน `empty_model_response` (content filter ฝั่ง GLM, เกิด 2 ครั้ง) — วิธีทดแทน: วิเคราะห์เชิงตัวเลข + ASCII rendering (`#`/`.` grid ~96 cols) แล้วให้ตาผู้ใช้ final check (บันทึกใน project memory แล้ว)

**เอกสารละเอียด:** [docs/2026-10-30-ink-mask-glyph-filter-fix.md](2026-10-30-ink-mask-glyph-filter-fix.md)

---

## ย้อนหลัง (backfill จาก git history ก่อนมีไฟล์นี้)

รายละเอียดเต็มอยู่ใน `git log` และ `docs/AI-WORKING-NOTES.md` — สรุปหัวข้อหลักต่อวัน:

- **2026-10-29** — `db793af`, `beeaccb`: บันทึกผลทดสอบ real-workload multi-variation cleaning (frontend UI flow + backend Python pipeline บน `scratch/all_75_pages/`) ลง AI-WORKING-NOTES; ทดสอบครอบคลุม full-page inpainting, MaskEditor fast-path, กู้ภาพเดิมทั้งจุด, `createInkMaskBlob` remnant clean
- **2026-10-28** — ชุดแก้ 15+ commits: stroke-targeted ink mask + remnant review 1-click buttons (`23e84d5`, `ea6096d`), กันผม/ภาพตัวละคร false-positive inpainting (`3b281a6`), safe mode default (`c2bd381`), live SFX policy toggle (`caa4745`), global Ctrl+F (`b43b87c`), stress test 40 หน้า (`09e4f6f`), accessibility fixes (`c6978a9`), glossary import merge + standalone start script (`99da500`), extension 401 backoff (`57072f4`)
- **ก่อนหน้า** — four-spec 15 tickets + G06 + live browser QA เสร็จและ push หมด (suite 236 ไฟล์ / 1,954 tests เขียว + pytest 245+3) — รายละเอียดใน AI-WORKING-NOTES.md
