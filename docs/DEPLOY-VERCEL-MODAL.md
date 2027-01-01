# Deploy SuperK Personal Cloud Mode (Vercel + Modal Free GPU)

คู่มือเปิดใช้ SuperK ออนไลน์ส่วนตัวจากมือถือ/นอกบ้านโดยไม่ต้องเปิดคอมทิ้งไว้ ใช้ **Vercel (Hobby ฟรี)** + **Modal Starter (เครดิต GPU ฟรี $30/เดือน, scale-to-zero)**

> หมายเหตุ: ชุดติดตั้งเริ่มต้นใน `ocr-service/requirements.in` และ `ocr-service/modal_app.py` ใช้ **AotCleaner (`aot_folded.onnx`)** เป็นตัวลบหลัก เว้นแต่จะติดตั้ง PyTorch และ `anime-manga-big-lama.pt` (หรือโมเดล ONNX Big LaMa) เพิ่มเติม.

## 1. Deploy `ocr-service` บน Modal (GPU T4)

```bash
pip install modal
modal setup

# สร้าง secret สำหรับล็อกไม่ให้คนอื่นยิง Modal GPU ตรง ๆ
modal secret create superk-cleaner-secret SUPERK_CLEANER_SECRET="เปลี่ยนเป็นรหัสสุ่มยาวๆ"

# Deploy FastAPI + GPU T4 (รอบแรกจะดาวน์โหลดโมเดล baseline ลง Modal Volume อัตโนมัติ)
modal deploy ocr-service/modal_app.py
```

หลัง deploy เสร็จ Modal จะแสดง URL เช่น `https://<your-workspace>--superk-ocr-service-fastapi-app.modal.run` ให้คัดลอกเก็บไว้

## 2. ตั้งค่า Environment Variables บน Vercel

ไปที่ **Vercel Dashboard → Project Settings → Environment Variables** แล้วเพิ่ม:

| Variable | ตัวอย่างค่า | หน้าที่ |
| :--- | :--- | :--- |
| `SUPERK_DEPLOY_MODE` | `cloud` | เปิดโหมดคลาวด์ (ปิด shutdown/disk-backup) |
| `SUPERK_ALLOWED_HOSTS` | `superk-mu.vercel.app` | โดเมนที่อนุญาตให้เรียก API |
| `SUPERK_ACCESS_PASSWORD` | `รหัสผ่านส่วนตัวของคุณ` | ล็อกหน้าเว็บ + API ด้วย Basic Auth และรองรับ header `x-superk-access-token` สำหรับส่วนขยาย |
| `SUPERK_PAIRING_TOKEN` | `โทเค็นสุ่มยาว 32+ ตัวอักษร` | *(ถ้าใช้ Chrome Extension ใน Cloud Mode)* ยืนยันตัวตนสำหรับ `/api/extension/*`, `/api/translate`, `/api/translation-review`, `/api/clean/v1/*` |
| `SUPERK_ALLOWED_EXTENSION_IDS` | `abcdefghijklmnop...` | *(แนะนำเมื่อเปิดใช้ Extension ใน Cloud Mode)* คั่นด้วยจุลภาคเพื่อจำกัด `chrome-extension://<id>` ที่อนุญาตผ่าน CORS preflight |
| `SUPERK_CLEANER_URL` | `https://...modal.run` | URL ของ Modal `ocr-service` (ใช้เป็น default cleaner ของทั้ง `/api/clean`, `/api/system/storage`, `/api/system/logs`) |
| `SUPERK_CLEANER_SECRET` | `รหัสเดียวกับใน Modal Secret` | ยืนยันตัวตนระหว่าง Vercel ↔ Modal ผ่าน `x-superk-cleaner-secret` (เมื่อตั้งค่า FastAPI จะปิด `/docs`, `/redoc`, `/openapi.json` อัตโนมัติ) |
| `GEMINI_API_KEY` | *(ไม่บังคับ)* | ใส่ได้ถ้าไม่อยากกรอก key ในมือถือ (หรือใส่ใน Settings เองแบบ BYOK) |

จากนั้นกด **Redeploy** บน Vercel เมื่อเปิดเว็บจากมือถือ/นอกบ้าน เบราว์เซอร์จะถามรหัสผ่าน (กรอก username อะไรก็ได้ + Password = `SUPERK_ACCESS_PASSWORD`) หากเชื่อมต่อจาก Chrome Extension ให้กรอก **Cloud Access Token** (ค่าเดียวกับ `SUPERK_ACCESS_PASSWORD`) และ **Pairing Token** (ค่าเดียวกับ `SUPERK_PAIRING_TOKEN`) ใน popup ของส่วนขยาย (เก็บแยกใน `chrome.storage.local`)

### เส้นทางที่ถูกจำกัด (`403`) และ Custom Headers ใน Cloud Mode

- เส้นทางที่ปิดใช้งานใน Cloud Mode (`403 Forbidden`):
  1. `GET /api/system/shutdown` และ `POST /api/system/shutdown`
  2. `GET /api/system/project-backup` และ `POST /api/system/project-backup`
  3. `GET /api/system/logs` และ `DELETE /api/system/logs`
  4. `GET /api/system/storage` (และ `GET /api/clean/v1/system/storage`)
  5. `POST /api/clean/v1/jobs/purge`
  6. `POST /api/clean/v1/jobs/flush-memory`
  7. `POST /api/clean/v1/models/unload`
- เส้นทางที่อนุญาตใน Cloud Mode เพื่อการลบข้อมูลโปรเจกต์:
  - `DELETE /api/clean/v1/projects/{projectId}` (อนุญาตเพื่อให้ผู้ใช้ลบภาพงาน OCR ของโปรเจกต์ตนเองได้).
- **Retention บน Modal Volume:** `ocr-service/modal_app.py` ตั้ง `SUPERK_MODAL_PROJECT_RETENTION_HOURS` ค่าเริ่มต้น `24` ชั่วโมง และเรียก `sweep_completed()` ก่อน `cache_volume.commit()` เพื่อป้องกันภาพผู้ใช้สะสมไม่จำกัด.
- Custom HTTP headers ที่รองรับข้าม Client ↔ Server ↔ Sidecar:
  - `x-superk-access-token`: ยืนยันตัวตนเข้า Cloud Mode แทน Basic Auth (ใช้โดย Extension)
  - `x-superk-pairing-token` / `Authorization: Bearer <token>`: ยืนยันตัวตนของ Chrome Extension
  - `x-superk-cleaner-url`, `x-superk-cleaner-secret`, `x-superk-cleaner-fallback`: เลือก remote cleaner (เช่น Colab/Modal) จากหน้า Settings
  - `x-superk-client`: ระบุ client type (เช่น `tauri-desktop`) สำหรับ bypass เงื่อนไขเฉพาะ desktop บน loopback

## 3. การใช้งาน Local Desktop เดิม

บนเครื่องที่บ้านไม่ต้องตั้งค่า `SUPERK_DEPLOY_MODE` (หรือปล่อยว่าง) — พฤติกรรมทั้งหมดจะทำงานแบบ local-only เหมือนเดิม 100%

> **หมายเหตุ Multi-Instance State (ADR-0022):** สถานะชั่วคราวของ extension (`settings`, `handoff`, `publish-back`) ใช้ `ServerEphemeralStore` (`lib/server/ephemeralStore.ts`) ซึ่งค่าเริ่มต้นเป็น `InMemoryEphemeralStore` เหมาะสำหรับ Local Desktop และ Personal Cloud แบบผู้ใช้คนเดียว หากขยายเป็นหลายอินสแตนซ์พร้อมกันควรเชื่อมต่อ distributed store ผ่าน `setServerEphemeralStore()`
