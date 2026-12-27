@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo Dang bien dich tien ich Chrome...
call pnpm --filter @facebook-publisher/shared build
if errorlevel 1 (
  echo Loi. Hay chay install.bat truoc.
  pause
  exit /b 1
)

call pnpm --filter @facebook-publisher/extension build
if errorlevel 1 (
  echo Bien dich extension that bai.
  pause
  exit /b 1
)

echo.
echo Xong. Trong Chrome mo chrome://extensions
echo Bat Developer mode, Load unpacked, chon thu muc:
echo   %~dp0apps\extension\.output\chrome-mv3
echo.
pause
exit /b 0
