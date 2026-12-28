@echo off
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-backend.ps1"
set EXITCODE=%ERRORLEVEL%
pause
exit /b %EXITCODE%