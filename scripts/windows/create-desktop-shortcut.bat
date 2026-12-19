@echo off
chcp 65001 > nul
:: Resolve project root (two levels up from scripts\windows\)
for %%I in ("%~dp0..\..") do set "ROOT_DIR=%%~fI"
cd /d "%ROOT_DIR%"
title SuperK Manga Translator - Create Desktop Shortcut

echo =====================================================================
echo          SuperK - สร้างชอร์ตคัตบนหน้าจอ Windows (Desktop)
echo =====================================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT_DIR%\scripts\create-desktop-shortcut.ps1" -ProjectRoot "%ROOT_DIR%"
if errorlevel 1 (
    echo.
    echo [ERROR] ไม่สามารถสร้าง Desktop Shortcut ได้ กรุณาตรวจสอบสิทธิ์ของระบบ
    pause
    exit /b 1
)

echo.
echo กดปุ่มใดๆ เพื่อปิดหน้าต่างนี้...
pause > nul
exit /b 0
