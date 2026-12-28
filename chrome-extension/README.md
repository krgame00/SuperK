# SuperK Chrome Extension

ส่วนเสริม Chrome สำหรับคลิกขวาที่ภาพมังงะแล้วแปลทับบนหน้าเว็บ ใช้ API `/api/translate`, `/api/translation-review`, และ `/api/clean/v1/jobs` ของระบบ SuperK หรือใช้ Gemini API Key โดยตรง

## ติดตั้งบนเครื่องนี้

1. เปิด Terminal ที่โฟลเดอร์โปรเจกต์ `manga-translator` รัน `npm run dev` (หรือเปิดแอป Tauri Desktop) แล้วเปิดระบบทิ้งไว้
   - ถ้า npm เรียกไม่ขึ้น ใช้ `node node_modules/next/dist/bin/next dev -H 127.0.0.1` แทน
   - ตั้งค่าผู้ให้บริการแปลใน `.env.local` เช่น `GEMINI_API_KEY` หรือตั้งค่าผ่านหน้า Settings ของเว็บหลัก
2. เปิด `chrome://extensions` ใน Chrome แล้วเปิด **Developer mode**
3. กด **Load unpacked** เลือกโฟลเดอร์ `<project-root>/chrome-extension` (โฟลเดอร์ที่มี `manifest.json`)
4. กดไอคอน SuperK เลือก **ใช้ระบบ SuperK ของฉัน** ใส่ `http://127.0.0.1:3000` (หรือ URL `https://` ของเซิร์ฟเวอร์ Cloud)
   - กรอก **Pairing Token** ที่คัดลอกจากหน้า Settings ของเว็บหลัก
   - หากต่อเซิร์ฟเวอร์ **Cloud Mode** (`SUPERK_DEPLOY_MODE=cloud`) ให้กรอก **Cloud Access Token** (ค่าเดียวกับ `SUPERK_ACCESS_PASSWORD`) เพิ่มเติม
5. กด **บันทึกการตั้งค่า** เปิดเว็บมังงะ คลิกขวาที่ภาพ → **แปลภาพมังงะด้วย SuperK**

หลังแก้ไฟล์ส่วนเสริม กด Reload ที่ `chrome://extensions` และรีเฟรชเว็บมังงะที่เปิดค้างอยู่

## การใช้งาน

- ค่าเริ่มต้นแปลเป็นภาษาไทย ใช้โมเดลอัตโนมัติจาก backend และซิงก์การตั้งค่าหลัก (`modelPreference`, `glossary`, `textStyle`, `targetLang`, `cleanMode`) จากเว็บหลักผ่าน `GET /api/extension/settings`
- โหมด **ใช้ระบบ SuperK ของฉัน** ส่งคำขอผ่านเซิร์ฟเวอร์ SuperK พร้อม Pairing Token (และ `x-superk-access-token` เมื่ออยู่ใน Cloud Mode) และรองรับการลบข้อความต้นฉบับแบบ **Inpainting** ผ่าน `/api/clean/v1/jobs`
- โหมด **ใช้ Gemini API Key โดยตรง** พยายามเรียก shared router ของ SuperK ก่อน และ fallback ไปเรียก Google Gemini โดยตรงเมื่อเซิร์ฟเวอร์ออฟไลน์
- ใน **ตัวเลือกการแปลและแสดงผล** เลือกโหมดลบข้อความได้ 3 แบบ ได้แก่ Inpainting (แนะนำ), ปิดพื้นขาว (`solid`), หรือวางคำแปลโดยไม่ปิดภาพเดิม (`stroke`)
- รองรับการจับภาพหน้าจอ (`captureVisibleTab`) สำหรับเว็บที่ล็อก Canvas รวมถึงส่งหน้าไปแก้ต่อใน SuperK Editor (`OPEN_EDITOR` -> `/api/extension/workspace/append`) และรับคำแปลที่แก้แล้วกลับมาแสดงทับบนหน้าอ่าน (`/api/extension/publish-back`)
- ผลลัพธ์คำแปลของแต่ละหน้าจะถูกเก็บแคชไว้ใน `chrome.storage.local` (จำกัดสูงสุด 20 หน้าแบบ LRU) จนกว่าจะลบหรือแปลใหม่

## ขอบเขตและข้อมูลที่ส่ง

- รองรับภาพ `<img>` ที่โหลดผ่าน HTTP/HTTPS หรือ data URL ขนาดไม่เกิน 20 MB รวมภาพใน iframe ที่ส่วนเสริมเข้าถึงได้ และโหมดจับภาพ viewport สำหรับหน้าเว็บที่ใช้ `<canvas>`
- ไม่รองรับ Chrome Web Store, หน้า `chrome://`, หรือ URL ที่ชี้ไปยังเครือข่ายภายใน/loopback (ป้องกัน SSRF)
- ส่วนเสริมขอสิทธิ์ HTTP/HTTPS เพื่อโหลดภาพจากเว็บไซต์/CDN และเรียก backend ที่ตั้งค่าไว้ การแปลเริ่มเมื่อผู้ใช้สั่งงานเท่านั้น
- คีย์ลับทั้งหมด (`pairingToken`, `cloudAccessToken`, `apiKey`) เก็บเฉพาะใน `chrome.storage.local` เท่านั้น และไม่ซิงก์ขึ้น `chrome.storage.sync` (หากพบค่าเก่าใน sync ระบบจะย้ายมา local และลบออกจาก sync อัตโนมัติ)
- การทดสอบอัตโนมัติใช้ API จำลอง ไม่ได้ยืนยันคุณภาพคำแปลหรือโควตาคีย์จริง

## แพ็กไฟล์เพื่อย้ายเครื่อง

จากโฟลเดอร์โปรเจกต์ รัน `node scripts/package-chrome-extension.mjs`

ได้ `dist/superk-chrome-extension.zip` แตก ZIP แล้วเลือกโฟลเดอร์ที่แตกด้วย Load unpacked เครื่องปลายทางต้องเข้าถึง backend ที่ตั้งค่าไว้ด้วย ยังไม่ได้เผยแพร่บน Chrome Web Store

## ตรวจสอบ

```powershell
node node_modules/vitest/vitest.mjs run tests/chrome-extension --root .
node node_modules/typescript/bin/tsc --noEmit
```

การเรียก API ข้ามโดเมนใช้ service worker และ host permissions ตาม [เอกสาร Chrome](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests) ไม่ต้องเปิด CORS ของ backend ให้ทุกเว็บไซต์

Strict policy bundle: run `node scripts/build-extension-policy.mjs` to regenerate
`policy.js` from `policy-entry.ts` and the canonical TypeScript language/review
modules. Packaging rebuilds this bundle and includes it by explicit allowlist.
The worker, popup and injected reader load it before translation code. Legacy
saved copies remain stored but require current target/source/review evidence
before reading. Blocked jobs offer source-backed review in SuperK. Publication
requires background approval; generated-text approval alone is insufficient.
Persisted proportional float layout snapshots are consumed when their text,
font, multiplier and frame identity match. Browser font availability is reported
as fallback when it cannot verify the persisted font.
