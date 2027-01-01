# ⚡ SuperK Manga Translator

สตูดิโอ **แปลและคลีนมังงะอัตโนมัติแบบ Local-First** ผสานพลัง **Local AI Inpainting (ลบตัวหนังสือบนเครื่อง 100% ฟรีและปลอดภัย)** ร่วมกับ **Multi-Model AI Translation (แปลภาษาไทยสละสลวยด้วย Gemini)**, **Smart Typesetter**, **Workspace QA Suite**, **Chrome Extension** และ **Desktop App (Tauri v2)**

![SuperK Studio Workspace](docs/assets/hero-workspace.jpg)

---

## 🌟 จุดเด่นของโปรเจกต์ (Key Features)

- 🧹 **Local-First AI Inpainting & Precision Artwork Protection:**
  - ตรวจจับข้อความมังงะอัตโนมัติด้วย **Comic Text Detector (CTD)** พร้อมตัวกรองแยกงานศิลปะออกจากข้อความ (ลดจุดหลอกบนเส้นผม เส้นพับเสื้อ ไฮไลต์ และผิวสีอ่อน)
  - ลบตัวอักษรและซ่อมฉากหลังด้วย **AotCleaner (`aot_folded.onnx`)** เป็นค่าเริ่มต้นบนชุดติดตั้งมาตรฐาน และรองรับ **Anime Big LaMa** เมื่อติดตั้ง PyTorch พร้อม `anime-manga-big-lama.pt` (หรือโมเดล ONNX Big LaMa)
  - **Mask Editor & Instant Local Restore:** พ่นแก้จุดคลีนเฉพาะส่วน หรือกด **`กู้ภาพเดิมทั้งจุด` / `กู้เฉพาะส่วน` / `ล้างกรอบนี้`** เพื่อคืนลายเส้นต้นฉบับระดับพิกเซลทันทีแม้เซิร์ฟเวอร์คลีนปิดอยู่
- 🛡️ **Workspace QA Suite (ตรวจงานทั้งเล่มก่อนส่งออก):**
  - **ตรวจภาพซ้ำตอนนำเข้า:** คำนวณลายนิ้วมือภาพทุกหน้า เตือนทันทีเมื่อพบหน้าซ้ำ พร้อมตัวเลือก *ใช้คำแปลเดิมร่วมกัน* (ซิงก์คำแปลอัตโนมัติ) / *แยกแปลอิสระ* / *ลบหน้าซ้ำ*
  - **สถานะความสมบูรณ์รายหน้า 4 ระดับ:** คำนวณจากข้อมูลจริง (*ยังไม่แปล / แปลแล้วแต่ยังไม่คลีน / คลีนแล้วรอตรวจ / พร้อมส่งออก*) แสดงบนแถบภาพตัวอย่าง พร้อมหน้าสรุปทั้งเล่มและระบบบล็อกการส่งออกโหมด *"พร้อมคำแปล"* เมื่อยังมีหน้าที่ยังไม่แปลหรือค้างจุดหลงเหลือระดับรุนแรง
  - **พาเนลตรวจงานไม่บังภาพ:** พาเนลตรวจข้อความต้นฉบับหลงเหลือจัดวางข้างภาพแบบไม่ทับตัวละครและปุ่มเปลี่ยนหน้า คลิกไฮไลต์ตำแหน่งบนภาพได้ทันที
- 🧠 **Cross-Page Memory, Story Summary & Auto-Suggest Glossary:**
  - จดจำบริบทข้ามหน้าและสรุปเนื้อเรื่องทั้งตอน พร้อมเสนอชื่อตัวละคร คำศัพท์เฉพาะ และสรรพนามลง **Glossary** อัตโนมัติเพื่อให้การแปลสม่ำเสมอทั้งเล่ม
  - รองรับ **Multi-API Key Pool (สูงสุด 10 คีย์)** สลับคีย์และโมเดลสำรองอัตโนมัติเมื่อชน `429 Rate Limit` และระบบตรวจซ่อมคำแปลทั้งเล่ม (`Quality Review & Repair`)
- 🔤 **Thai Manga Font Pack (16 ฟอนต์ไทยคัดพิเศษ) & Smart Typesetter:**
  - มาพร้อมฟอนต์มังงะไทย 16 แบบ แบ่ง 4 หมวด (*ลายมือ*, *บทพูดโมเดิร์น*, *แอ็กชัน/SFX*, *บรรยาย*) และรองรับอัปโหลดฟอนต์เอง (`.ttf`, `.otf`, `.woff`, `.woff2`)
  - จัดวางข้อความตามทรงวงรีของบับเบิล (Oval Chord Geometry), โหมด **`ขยายตัวใหญ่พิเศษ (XL)`**, และโหมด **`ขาว-ดำ / ดำ-ขาว / ดำล้วน`** (ADR 0016)
- 🖥️ **Multi-Platform (Web App, Tauri v2 Desktop, Cloud Mode & Chrome Extension):**
  - **Desktop App (Tauri v2):** แอปเดสก์ท็อปพร้อม Process Supervisor, System Tray, OS Credential Store, Native Folder Picker และการบันทึกไฟล์ส่งออกลงโฟลเดอร์โดยตรง
  - **Web App & Cloud Mode:** ใช้งานได้ทั้งแบบ Local (`http://127.0.0.1:3000`) และ Cloud Mode บน Vercel (ตัวอย่างการตั้งค่าดูที่ [docs/DEPLOY-VERCEL-MODAL.md](docs/DEPLOY-VERCEL-MODAL.md))
  - **SuperK Chrome Extension:** ส่งหน้ามังงะจากเบราว์เซอร์เข้ามาคลีน/แปลและซิงก์คำแปลกลับไปแสดงผล
  - รองรับการนำเข้าและส่งออก `PNG`, `JPG`, `WEBP`, `ZIP`, `CBZ` และ `PDF`

---

## 🖥️ ความต้องการของระบบ (System Requirements)

| รายการ | ความต้องการขั้นต่ำ | แนะนำสำหรับใช้งาน |
| :--- | :--- | :--- |
| **ระบบปฏิบัติการ** | Windows 10/11 (64-bit), Linux, macOS | Windows 11 (64-bit) |
| **Node.js** | v20.x หรือ v22.x LTS | **Node.js v22 LTS** |
| **Python** | Python 3.11 หรือ 3.12 (64-bit) | **Python 3.12 (via `uv` หรือ `venv`)** |
| **RAM** | 8 GB | **16 GB ขึ้นไป** |
| **พื้นที่ว่างบนดิสก์** | ~3 GB (Dependencies + โมเดล AI) | SSD |
| **การ์ดจอ (GPU)** | ไม่จำเป็น (รัน CPU ได้ 100%) | NVIDIA / AMD / Intel GPU (DirectML / CUDA) |
| **API Key สำหรับการแปล** | Google Gemini API Key | คีย์จาก [Google AI Studio](https://aistudio.google.com/) |

---

## 🚀 การติดตั้ง (Installation)

### 1. โคลนโปรเจกต์
```powershell
git clone https://github.com/krgame00/SuperK.git
cd SuperK
```

### 2. ติดตั้ง Backend (`ocr-service`)
```powershell
cd ocr-service
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.in
```
> *หมายเหตุสำหรับ Windows GPU (DirectML):* แนะนำใช้ `onnxruntime-directml==1.24.4` และ `protobuf==3.20.3` หรือหากรันบน CPU ล้วนสามารถติดตั้ง PyTorch CPU ได้ด้วย `pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu`

ดาวน์โหลดโมเดล AI (Comic Text Detector + Anime Big LaMa) ลงใน `ocr-service/models/`:
```powershell
python scripts/install_models.py --all
cd ..
```

### 3. ติดตั้ง Frontend (Next.js)
```powershell
npm install
```
สร้างไฟล์ `.env.local` ที่ root (หรือกรอกคีย์ผ่านหน้า **ตั้งค่า (Settings)** ในแอปได้โดยตรง):
```env
GEMINI_API_KEY=AIzaSyYourGeminiApiKeyHere
```
> 💡 ใส่หลายคีย์คั่นด้วย `,` หรือใส่แยกช่องใน Settings (สูงสุด 10 คีย์) เพื่อเปิด Auto-Key Rotation

---

## 🎯 วิธีเปิดใช้งาน (How to Run)

### วิธีที่ 1: เปิดคลิกเดียวบน Windows (แนะนำ)
ดับเบิลคลิก **`SuperK-Launcher.vbs`** หรือ **`start.bat`** ที่โฟลเดอร์หลัก:
- ระบบจะเปิดทั้ง **Backend OCR & Cleaner (`:8765`)** และ **Frontend (`:3000`)** พร้อม **Watchdog** คอยกู้คืนบริการอัตโนมัติ
- ปิดระบบทั้งหมดได้จากปุ่ม **Shutdown** ใน Settings หรือดับเบิลคลิก **`stop.bat`**
- *(ทางเลือกเสริม)* รัน Production แบบไม่เปิด Watchdog ผ่าน **`start-prod.bat`** หรือสร้างทางลัดบนหน้าจอด้วย `npm run shortcut` (หรือ `scripts/windows/create-desktop-shortcut.bat`)

### วิธีที่ 2: รันโหมดพัฒนา (Dev Mode)
```powershell
# หน้าต่างที่ 1 — Backend OCR Service (:8765)
.\ocr-service\run.ps1

# หน้าต่างที่ 2 — Frontend Next.js (:3000)
npm run dev
```

### วิธีที่ 3: Desktop App (Tauri v2)
```powershell
npm run tauri:dev      # รันโหมดพัฒนา
npm run tauri:build    # บิลด์ตัวติดตั้ง Desktop
```

---

## 🏗️ สถาปัตยกรรมระบบ (Architecture)

```mermaid
graph TD
    User([ผู้ใช้งาน]) -->|Web / Tauri v2 Desktop| Frontend[Next.js 16 + React 19 Workspace]
    Frontend -->|ภาพมังงะ| BackendProxy[/api/clean Proxy Route/]
    BackendProxy -->|HTTP POST :8765| FastAPIService[FastAPI OCR & Cleaner Service]

    subgraph "Local AI Engine (:8765)"
        FastAPIService --> Detector[Comic Text Detector - CTD ONNX]
        FastAPIService --> Inpainter[AnimeLaMa ONNX Runtime - DirectML / CPU]
        Detector -->|พิกัดข้อความ + Artwork Filter + Mask| Inpainter
    end

    Frontend -->|OCR Regions + Story Context| TranslateRoute[/api/translate Route/]

    subgraph "Translation & Quality Cloud"
        TranslateRoute --> GeminiAPI[Google Gemini API]
        ReviewRoute[/api/translation-review/] --> GeminiAPI
    end

    GeminiAPI -->|คำแปลภาษาไทย + Glossary Suggestions| Frontend
    Inpainter -->|ภาพคลีน + Residual Probe QA| Frontend
    Frontend -->|Smart Typesetter + Custom Font Overlay| User
```

### โครงสร้างโฟลเดอร์หลัก
- `src/`, `components/`, `hooks/`, `lib/` — Next.js 16 Workspace, Typesetter, QA Suite และ Translation Pipeline
- `ocr-service/` — Python FastAPI OCR, Artwork Silhouette Filter, Mask Refiner และ LaMa Inpainting
- `src-tauri/` — Tauri v2 Desktop Shell (Rust Process Supervisor, Tray, Native Export)
- `chrome-extension/` — ส่วนขยาย Chrome สำหรับดึงภาพและซิงก์คำแปลจากเบราว์เซอร์
- `notebooks/` — โน้ตบุ๊ก Google Colab GPU สำหรับรัน `ocr-service` ฟรีบน T4 (`SuperK_Colab_OCR.ipynb`)
- `scripts/` — สคริปต์บิลด์, Watchdog และสคริปต์เสริมสำหรับ Windows (`scripts/windows/`)
- `docs/` — เอกสารออกแบบและคู่มือ (`DESIGN.md`, `PRODUCT.md`, `DEPLOY-COLAB.md`, `DEPLOY-VERCEL-MODAL.md`, `AI-WORKING-NOTES.md`)

---

## 🧪 ชุดทดสอบ (Test Suites)

```powershell
# Backend OCR Service (370+ tests)
cd ocr-service
.\.venv\Scripts\ruff check app scripts tests
.\.venv\Scripts\pytest tests -q
cd ..

# Frontend Typecheck, Lint, Unit Tests (2,600+ tests) & E2E
npx tsc --noEmit
npm run lint
npm test
npm run test:e2e
```

---

## ❓ ปัญหาที่พบบ่อย (Troubleshooting)

1. **เชื่อมต่อ Local Cleaning Service ไม่ได้:** ตรวจสอบว่ารัน `SuperK-Launcher.vbs` / `start.bat` หรือ `.\ocr-service\run.ps1` แล้ว และพอร์ต `8765` เปิดทำงานอยู่ (ฟังก์ชัน `กู้ภาพเดิมทั้งจุด` / `กู้เฉพาะส่วน` ทำงานได้ทันทีแม้เซิร์ฟเวอร์คลีนปิด)
2. **เจอ `429 Quota Exceeded` ระหว่างแปล:** เพิ่ม Gemini API Key สำรองใน **ตั้งค่า (Settings)** (รองรับสูงสุด 10 คีย์) เพื่อเปิดการสลับคีย์อัตโนมัติ
3. **Windows รันสคริปต์ PowerShell ไม่ได้:** รันใน PowerShell (Admin): `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser`

---

## 🔒 ความเป็นส่วนตัวและการส่งข้อมูลไปยัง AI ภายนอก (Privacy & Data Notice)

- **โหมด Local-First:** การตรวจจับข้อความ (CTD), การคลีนลบตัวหนังสือ (`ocr-service`), การจัดเก็บโปรเจกต์ (`IndexedDB` + `saved_projects/`) และการจัดวางฟอนต์ทั้งหมดทำงานบนเครื่องของคุณ 100%
- **บริการแปลภาษาภายนอก:** เมื่อกดแปลภาษาหรือตรวจคุณภาพคำแปล ภาพหน้ามังงะและข้อความที่เกี่ยวข้องจะถูกส่งไปยัง **Google Gemini API** หรือผู้ให้บริการที่คุณเลือกเอง (Local/Cloud OpenAI-Compatible เช่น **OpenRouter, Groq, Mistral, NVIDIA NIM**, custom proxy `SUPERK_TRANSLATE_BASE_URL`, และ Remote Cleaner บน **Modal** หรือ **Google Colab**) ผ่าน API Key ของคุณเอง (BYOK) โดยแอปไม่ส่งต่อคีย์ของคุณไปยังบุคคลที่สาม และปิดการทำดัชนีค้นหา (`robots.txt: Disallow: /`)
- **การเก็บข้อมูลฝั่งเบราว์เซอร์/คลาวด์/ส่วนเสริม:** บนโหมดเว็บ คีย์ผู้ใช้และ log ระบบ (`superk_system_logs`, อายุ 7 วัน) เก็บอยู่ใน `localStorage` ของเบราว์เซอร์ (แอปเดสก์ท็อป Tauri เก็บ Gemini API Key ใน OS Credential Store). งาน OCR บน Modal Cloud เปิดการล้างอัตโนมัติตามอายุ `SUPERK_MODAL_PROJECT_RETENTION_HOURS` (ค่าเริ่มต้น 24 ชั่วโมง) ส่วน Chrome Extension เก็บแคชคำแปลและภาพคลีนสูงสุด 20 หน้าไว้ใน `chrome.storage.local` (FIFO) และไม่เก็บ API Key ลง `chrome.storage.sync`.
- **เอกสารปฏิบัติการและแผนปล่อยระบบ:** ดูคู่มือกู้คืนและรับมือเหตุขัดข้องที่ [docs/RUNBOOK.md](docs/RUNBOOK.md) และแผนปล่อยระบบที่ [docs/plans/release-plan-v0.2.md](docs/plans/release-plan-v0.2.md)

---

## 📄 ใบอนุญาต (License)

- Source code ในโปรเจกต์นี้เผยแพร่ภายใต้ **[MIT License](LICENSE)**
- โมเดล AI ของบุคคลที่สามมีใบอนุญาตเฉพาะของแต่ละโมเดล (ดูรายละเอียดใน [ocr-service/THIRD_PARTY_MODELS.md](ocr-service/THIRD_PARTY_MODELS.md))
