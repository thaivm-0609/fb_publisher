# Facebook Publisher - cai dat (PowerShell; on dinh tren Windows 11)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
. (Join-Path $PSScriptRoot "scripts\ensure-pnpm.ps1")

Write-Host "========================================"
Write-Host " Facebook Publisher - Cai dat lan dau"
Write-Host "========================================"
Write-Host ""

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "KHONG TIM THAY Node.js."
    Write-Host "1. Mo trinh duyet, vao: https://nodejs.org"
    Write-Host "2. Tai ban LTS, cai dat, roi khoi dong lai may."
    Write-Host "3. Chay lai file nay."
    exit 1
}

$nodeVer = node -v 2>$null
Write-Host "Phat hien Node.js $nodeVer"
Write-Host ""

Ensure-Pnpm

Write-Host ""
Write-Host "Dang tai thu vien (co the mat 1-3 phut)..."
pnpm install
if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "Cai dat that bai."
    $major = 0
    if ($n = node -p "parseInt(process.versions.node.split('.')[0],10)" 2>$null) { $major = [int]$n }
    if ($major -ge 25) {
        Write-Host "Node $major thuong can goi better-sqlite3 moi (co ban build san cho Windows)."
        Write-Host "Hay cap nhat code moi nhat roi chay lai install.bat."
        Write-Host "Hoac cai Node.js LTS v22/v24 tu https://nodejs.org (khong can Visual Studio)."
    }
    Write-Host "Neu van thay node-gyp / Visual Studio: cap nhat code, hoac cai"
    Write-Host "  Build Tools for Visual Studio -> Desktop development with C++"
    exit 1
}

Write-Host ""
Write-Host "Dang bien dich ung dung..."
pnpm --filter @facebook-publisher/shared build
if ($LASTEXITCODE -ne 0) { Write-Host "Bien dich goi shared that bai."; exit 1 }

pnpm --filter @facebook-publisher/backend build
if ($LASTEXITCODE -ne 0) { Write-Host "Bien dich backend that bai."; exit 1 }

pnpm --filter @facebook-publisher/extension build
if ($LASTEXITCODE -ne 0) { Write-Host "Bien dich tien ich Chrome that bai."; exit 1 }

Write-Host ""
Write-Host "========================================"
Write-Host " Cai dat xong."
Write-Host " 1. Chay start-backend.bat"
Write-Host " 2. Chrome: chrome://extensions - Developer mode - Load unpacked"
Write-Host "    Thu muc: apps\extension\.output\chrome-mv3"
Write-Host "========================================"
exit 0