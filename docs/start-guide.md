# SuperK - Manga Translator

เอกสารหลักฉบับเต็มอยู่ที่ [README.md](../README.md)

## วิธีเปิด

1. เปิด Local OCR/Cleaner Service (`ocr-service`):
```powershell
cd ocr-service
.\run.ps1
```

2. เปิดเว็บแอป Next.js (อีกหน้าต่างหนึ่ง):
```powershell
npm run dev
```

เปิด http://localhost:3000

## Stack
- Next.js 16 + Gemini Vision API (OCR + แปล)
- Local `ocr-service` (Comic Text Detector ONNX + AOT/LaMa Inpainting)
- Text overlay ทับลงบนภาพ

## Features
- แปล manga ทุกภาษา
- Source language selector และ Glossary/Story Context
- Text style customization (font, color, outline, size)
- Undo/Redo + Keyboard shortcuts
- Download PNG/JPG/WEBP/ZIP/CBZ/PDF
- Drag & drop reorder pages
