@echo off
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build-extension.ps1"
pause
exit /b %ERRORLEVEL%