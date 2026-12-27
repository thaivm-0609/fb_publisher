@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ========================================
echo  Facebook Publisher - Khoi dong
echo ========================================
echo.

if not exist "apps\backend\dist\server.js" (
  echo Chua cai dat xong.
  echo Hay chay file install.bat truoc, doi den khi bao "Cai dat xong".
  echo.
  pause
  exit /b 1
)

echo Chuong trinh dang chay.
echo.
echo Mo Chrome hoac Edge, dan dia chi nay vao thanh dia chi:
echo   http://127.0.0.1:3789/api/health
echo.
echo Neu thay dong chu "status":"ok" la thanh cong.
echo.
echo KHONG DONG cua so nay khi dang dung.
echo De tat: nhan Ctrl+C, roi chon Y neu hoi.
echo.
call pnpm start:backend
echo.
echo Chuong trinh da dung.
pause
exit /b 0
