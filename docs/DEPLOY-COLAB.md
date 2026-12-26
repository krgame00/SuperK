# ใช้งาน SuperK ร่วมกับ Google Colab GPU (T4 ฟรี)

คู่มือใช้ **Google Colab (T4 GPU ฟรี)** เป็นเซิร์ฟเวอร์คลีนภาพ (`ocr-service`) ให้กับ SuperK โดยยังคงเปิดหน้าเว็บ SuperK บน **เครื่องของคุณ (`http://127.0.0.1:3000`)** หรือ **Vercel Cloud Mode** เพื่อรักษาข้อมูลโปรเจกต์ใน IndexedDB, Glossary และ API Keys ไว้เหมือนเดิมทุกประการ

[![Open In Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/krgame00/SuperK/blob/main/notebooks/SuperK_Colab_OCR.ipynb)

---

## 1. เปิดรัน `ocr-service` บน Google Colab

1. เปิดโน้ตบุ๊ก [`notebooks/SuperK_Colab_OCR.ipynb`](../notebooks/SuperK_Colab_OCR.ipynb) ใน Google Colab
2. เปลี่ยน Runtime เป็น GPU: **Runtime → Change runtime type → Hardware accelerator: `T4 GPU`** → **Save**
3. รัน **Cell 1** (ตั้งค่าและเช็ก GPU)
   - `USE_GOOGLE_DRIVE_CACHE = True` *(แนะนำ)*: แคชโมเดล AI (~292 MB) ไว้ใน Google Drive (`MyDrive/SuperK-OCR/models`) เพื่อไม่ต้องโหลดซ้ำในรอบถัดไป
   - `TUNNEL_PROVIDER = "cloudflared"` *(ฟรี ไม่ต้องสมัคร)* หรือ `"ngrok"` (ใส่ `NGROK_AUTHTOKEN`)
4. รัน **Cell 2** เพื่อโคลน repo, ติดตั้งแพ็กเกจ (ใช้ PyTorch CUDA ของ Colab ร่วมกับ `onnxruntime-gpu`) และดาวน์โหลดโมเดลที่ยืนยัน SHA-256 แล้ว
5. รัน **Cell 3** ค้างไว้ ระบบจะแสดงค่า 2 บรรทัดสำหรับคัดลอก:
   - **`Cleaner URL`** เช่น `https://xxxx-xxxx.trycloudflare.com`
   - **`Cleaner Secret`** รหัสสุ่มสำหรับยืนยันตัวตนใน header `x-superk-cleaner-secret`

> **หมายเหตุเรื่องประสิทธิภาพบน T4:** โน้ตบุ๊กตั้งค่า `SUPERK_PREFER_TORCH_LAMA=1` และ `SUPERK_MODEL_IDLE_TIMEOUT_SECONDS=0` ให้โดยอัตโนมัติ เพื่อให้ CTD รันผ่าน ONNX CUDA และ Anime Big LaMa (`anime-manga-big-lama.pt`) รันผ่าน PyTorch CUDA เต็มสปีดบน T4

---

## 2. เชื่อมต่อจากหน้าเว็บ SuperK (ไม่ต้องแก้ `.env.local` หรือรีสตาร์ต)

1. เปิด SuperK (Local หรือ Vercel Cloud Mode) → กด **ตั้งค่า (Settings)**
2. เลื่อนลงไปที่การ์ด **Remote / Colab Cleaner (GPU)**
3. วาง **Cleaner URL** และ **Cleaner Secret** ที่ได้จาก Colab Cell 3
4. กด **บันทึกและทดสอบการเชื่อมต่อ**
   - หากสำเร็จจะขึ้นสถานะสีเขียวพร้อมเวลาตอบกลับและข้อมูล GPU (เช่น `เชื่อมต่อ Remote / Colab สำเร็จ · GPU (CUDA)`)
   - จากนั้นกดคลีนภาพ / แก้ Mask / ล้างแคช ได้ตามปกติ ระบบจะส่งงานทั้งหมดไปประมวลผลบน Colab GPU ให้อัตโนมัติ
5. เมื่อเลิกใช้ Colab กดปุ่ม **ใช้ค่าเริ่มต้น** เพื่อสลับกลับไปใช้เซิร์ฟเวอร์ในเครื่อง (`127.0.0.1:8765`) หรือค่า `SUPERK_CLEANER_URL` บน Vercel ทันที

---

## 3. ความปลอดภัย (SSRF & Secret Isolation)

- URL ภายนอกที่กรอกใน Settings จะถูกตรวจบนเซิร์ฟเวอร์ด้วย `lib/server/cleanerUrlGuard.ts` ก่อนส่งคำขอออกทุกครั้ง:
  - บังคับ `https://` สำหรับโฮสต์ภายนอก, ปฏิเสธ credentials ที่ฝังใน URL, ปิด redirect (`redirect: "error"`), และตรวจ DNS หลัง resolve เพื่อบล็อก IP ภายใน (RFC1918 / Loopback / CGNAT / Link-Local / Cloud Metadata `169.254.169.254`)
  - หากใช้เซิร์ฟเวอร์ใน LAN (เช่นเครื่อง GPU อีกเครื่องในบ้าน) สามารถอนุญาตเฉพาะโฮสต์ที่ต้องการผ่าน env `SUPERK_ALLOWED_CLEANER_HOSTS`
- **Secret Isolation:** เมื่อใช้ Custom Remote URL จาก Settings ตัว proxy จะส่งเฉพาะ `Cleaner Secret` ที่ผู้ใช้กรอกเท่านั้น และ **ไม่ส่ง** `process.env.SUPERK_CLEANER_SECRET` ของเซิร์ฟเวอร์ (เช่น Modal secret) ออกไปเด็ดขาด
