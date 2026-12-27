@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ========================================
echo  Facebook Publisher - Cai dat lan dau
echo ========================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo KHONG TIM THAY Node.js.
  echo 1. Mo trinh duyet, vao: https://nodejs.org
  echo 2. Tai ban LTS, cai dat, roi khoi dong lai may.
  echo 3. Chay lai file nay.
  echo.
  pause
  exit /b 1
)

echo Dang bat pnpm ^(trinh quan ly goi^)...
call corepack enable
call corepack prepare pnpm@9.15.0 --activate
if errorlevel 1 (
  echo Loi khi kich hoat pnpm. Hay khoi dong lai may roi chay lai file nay.
  pause
  exit /b 1
)

echo.
echo Dang tai thu vien (co the mat 1-3 phut)...
call pnpm install
if errorlevel 1 (
  echo Cai dat that bai. Kiem tra mang Internet roi thu lai.
  pause
  exit /b 1
)

echo.
echo Dang bien dich ung dung...
call pnpm --filter @facebook-publisher/shared build
if errorlevel 1 (
  echo Bien dich goi shared that bai.
  pause
  exit /b 1
)

call pnpm --filter @facebook-publisher/backend build
if errorlevel 1 (
  echo Bien dich backend that bai.
  pause
  exit /b 1
)

call pnpm --filter @facebook-publisher/extension build
if errorlevel 1 (
  echo Bien dich tien ich Chrome that bai.
  pause
  exit /b 1
)

echo.
echo ========================================
echo  Cai dat xong.
echo  1. Chay start-backend.bat
echo  2. Chrome: chrome://extensions → Developer mode → Load unpacked
echo     Thu muc: apps\extension\.output\chrome-mv3
echo ========================================
echo.
pause
exit /b 0
