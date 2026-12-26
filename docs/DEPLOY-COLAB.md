# ใช้งาน SuperK ร่วมกับ Google Colab GPU (T4 ฟรี + Auto-Connect)

คู่มือใช้ **Google Colab (T4 GPU ฟรี)** เป็นเซิร์ฟเวอร์คลีนภาพ (`ocr-service`) ให้กับ SuperK โดยยังคงเปิดหน้าเว็บ SuperK บน **เครื่องของคุณ (`http://127.0.0.1:3000`)** หรือ **Vercel Cloud Mode** เพื่อรักษาข้อมูลโปรเจกต์ใน IndexedDB, Glossary และ API Keys ไว้เหมือนเดิมทุกประการ

[![Open In Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/krgame00/SuperK/blob/main/notebooks/SuperK_Colab_OCR.ipynb)

---

## 1. วิธีเชื่อมต่ออัตโนมัติ (Auto-Connect) — เลือกได้ 2 แบบ

### แบบ A: เชื่อมต่ออัตโนมัติ 100% ด้วย Fixed Domain + Colab Secrets *(แนะนำสำหรับใช้ประจำ)*

ตั้งค่าครั้งเดียวใน **Colab Secrets (ไอคอนลูกกุญแจ 🔑 แถบซ้ายของ Colab)** แล้วเปิดสิทธิ์เข้าถึงให้โน้ตบุ๊ก:

| ชื่อ Colab Secret | ตัวอย่างค่า | ใช้เมื่อ |
| --- | --- | --- |
| `SUPERK_CLEANER_SECRET` | รหัสลับคงที่ของคุณ (เช่นสุ่ม 32 ตัวอักษร) | ใช้ร่วมกันทั้ง ngrok และ Cloudflare เพื่อให้ Secret คงที่ทุกรอบ |
| `NGROK_AUTHTOKEN` | `2abc...` | ใช้โหมด `TUNNEL_PROVIDER = "ngrok"` |
| `NGROK_DOMAIN` | `your-static-name.ngrok-free.app` | ฟรี 1 Static Domain จากหน้าเว็บ ngrok — ทำให้ URL คงที่ทุกรอบ |
| `CLOUDFLARE_TUNNEL_TOKEN` | `eyJh...` | ใช้โหมด `TUNNEL_PROVIDER = "cloudflared"` แบบ Named Tunnel |
| `CLOUDFLARE_PUBLIC_URL` | `https://cleaner.yourdomain.com` | URL โดเมนคงที่ของ Cloudflare Named Tunnel |
| `SUPERK_APP_URL` *(ไม่บังคับ)* | `https://your-superk.vercel.app` | ตั้งปลายทางปุ่ม 1-คลิก (ค่าเริ่มต้น `http://127.0.0.1:3000`) |

**ขั้นตอนใช้งานรอบถัดไป:**
1. บันทึก URL คงที่ + `SUPERK_CLEANER_SECRET` ใน SuperK → **Settings → Remote / Colab Cleaner (GPU)** เพียง **ครั้งแรกครั้งเดียว**
2. รอบต่อไปแค่เปิดโน้ตบุ๊กแล้วกด **Runtime → Run all** (ติ๊ก `SKIP_SELF_TEST = True` ใน Cell 3 เพื่อให้บูตเร็วขึ้น)
3. หน้าเว็บ SuperK จะตรวจสถานะและเชื่อมต่อ Colab GPU ให้อัตโนมัติทันที โดยไม่ต้องคัดลอก URL ใหม่

### แบบ B: ลิงก์เชื่อมต่อ 1-คลิก (Magic Connect Link — ฟรี ไม่ต้องสมัครเพิ่ม)

1. เปิดโน้ตบุ๊ก [`notebooks/SuperK_Colab_OCR.ipynb`](../notebooks/SuperK_Colab_OCR.ipynb) และเลือก **Runtime → Change runtime type → `T4 GPU`**
2. คงค่า `TUNNEL_PROVIDER = "cloudflared"` และ `USE_GOOGLE_DRIVE_CACHE = True` *(แคชโมเดล ~292 MB บน `MyDrive/SuperK-OCR/models`)*
3. รัน **Cell 1 → Cell 2 → Cell 3 (ทดสอบ GPU) → Cell 4 (เปิดเซิร์ฟเวอร์ + Tunnel)**
4. กดปุ่ม **⚡ เชื่อมต่อ SuperK อัตโนมัติ (1-คลิก)** ในผลลัพธ์ของ Cell 4:
   - ลิงก์ส่งค่าผ่าน `#superk-cleaner=<base64url>` (Hash Fragment ที่ไม่ถูกส่งไป HTTP server หรือ proxy log)
   - เมื่อเปิด SuperK ระบบจะ **ลบ `#superk-cleaner=...` ออกจากแถบ URL ทันที** และแสดงหน้าต่างยืนยันโฮสต์ปลายทางก่อนบันทึกและทดสอบการเชื่อมต่อ

---

## 2. การตรวจสถานะอัตโนมัติ & Auto-Fallback

- **Auto-Check:** เมื่อเปิดหน้าเว็บ SuperK หรือเปิด **Settings** โดยที่มี Remote/Colab URL บันทึกไว้อยู่แล้ว ระบบจะตรวจ `/api/clean/v1/models/status` ให้อัตโนมัติ (แสดงสถานะ `GPU (CUDA)` หรือแจ้งเตือนหาก Colab ปิดอยู่)
- **Opt-in Auto-Fallback:** ในการ์ด **Remote / Colab Cleaner (GPU)** มีตัวเลือก **"สลับกลับเซิร์ฟเวอร์หลักอัตโนมัติเมื่อ Colab ปิด (Auto-Fallback)"**:
  - เมื่อเปิดไว้ คำขอคลีนจะส่ง header `x-superk-cleaner-fallback: 1`
  - หาก Colab Tunnel ปิดอยู่หรือหลุด (network error หรือ HTTP `502` / `503` / `504` / `530`) proxy `/api/clean/[...path]` จะสลับกลับไปใช้เซิร์ฟเวอร์หลัก (`127.0.0.1:8765` หรือ `SUPERK_CLEANER_URL`) ให้อัตโนมัติพร้อม header `x-superk-cleaner-fallback-used: 1`
  - **ปิดไว้เป็นค่าเริ่มต้น** เพื่อไม่ให้สลับไปใช้ CPU โดยไม่รู้ตัว และในโหมดทดสอบการเชื่อมต่อ (`probeCleanerStatus`) จะตรวจปลายทาง Colab โดยตรงเสมอเพื่อแสดงสถานะจริง

> **ผลวัดจริงบน Tesla T4 GPU:** โน้ตบุ๊กตั้งค่า `SUPERK_PREFER_TORCH_LAMA=1` และ `SUPERK_MODEL_IDLE_TIMEOUT_SECONDS=0` ให้โดยอัตโนมัติ บน T4 จริง (PyTorch `2.14.1+cu130` + ONNX `CUDAExecutionProvider` + PyTorch CUDA `AnimeLamaCleaner`) โหลด pipeline ใน `3.0 วินาที` และคลีนหน้าตัวอย่าง `public/demo/page.png` (10 regions) เสร็จใน **`6.42 วินาที`** (เทียบกับ `~32.5 วินาที` บน CPU)

---

## 3. ความปลอดภัย (SSRF, Magic Link & Secret Isolation)

- **SSRF Guard (`lib/server/cleanerUrlGuard.ts`):** URL ภายนอกต้องเป็น `https://` เท่านั้น, ปฏิเสธ embedded credentials/query/hash, ปิด redirect (`redirect: "error"`), และตรวจ DNS หลัง resolve เพื่อบล็อก IP ภายใน (RFC1918 / Loopback / CGNAT / Link-Local / Cloud Metadata `169.254.169.254`). หากใช้เครื่อง GPU ใน LAN สามารถอนุญาตเฉพาะโฮสต์ผ่าน env `SUPERK_ALLOWED_CLEANER_HOSTS`
- **Secret Isolation:** เมื่อส่งคำขอไปยัง Custom Remote URL ตัว proxy จะส่งเฉพาะ `x-superk-cleaner-secret` ที่ผู้ใช้กำหนดเท่านั้น และ **ไม่ส่ง** `process.env.SUPERK_CLEANER_SECRET` ของเซิร์ฟเวอร์ (เช่น Modal secret) ออกไปเด็ดขาด; และเมื่อทำ Auto-Fallback กลับเซิร์ฟเวอร์หลัก จะส่งเฉพาะ `process.env.SUPERK_CLEANER_SECRET` ของเซิร์ฟเวอร์เท่านั้น
- **Magic Link Safety:** พารามิเตอร์เชื่อมต่อ 1-คลิกอยู่ใน `#hash` เท่านั้น (ไม่หลุดไป server log/Referer), ถูกล้างออกจากแถบ URL ทันทีด้วย `history.replaceState`, และบังคับให้ผู้ใช้กดยืนยันโฮสต์ปลายทางใน `<dialog>` ก่อนบันทึกเสมอ
