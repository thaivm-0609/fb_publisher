# Facebook Publisher - cai dat (PowerShell; on dinh tren Windows 11)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$env:PATH = @(
    "$env:ProgramFiles\nodejs",
    ${env:ProgramFiles(x86)} + "\nodejs",
    "$env:APPDATA\npm",
    "$env:LOCALAPPDATA\pnpm",
    $env:PATH
) -join ";"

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

$corepack = Join-Path $env:ProgramFiles "nodejs\corepack.cmd"
if (-not (Test-Path $corepack)) { $corepack = "corepack" }

Write-Host "Dang bat pnpm (trinh quan ly goi)..."
& $corepack enable
if ($LASTEXITCODE -ne 0) { throw "corepack enable failed" }
& $corepack prepare pnpm@9.15.0 --activate
if ($LASTEXITCODE -ne 0) {
    Write-Host "Loi khi kich hoat pnpm. Hay khoi dong lai may roi chay lai."
    exit 1
}

Write-Host ""
Write-Host "Dang tai thu vien (co the mat 1-3 phut)..."
pnpm install
if ($LASTEXITCODE -ne 0) {
    Write-Host "Cai dat that bai. Kiem tra mang Internet roi thu lai."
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