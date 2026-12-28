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
Write-Host " Facebook Publisher - Khoi dong"
Write-Host "========================================"
Write-Host ""

$server = Join-Path $PSScriptRoot "apps\backend\dist\server.js"
if (-not (Test-Path $server)) {
    Write-Host "Chua cai dat xong."
    Write-Host 'Hay chay file install.bat truoc, doi den khi bao "Cai dat xong".'
    exit 1
}

Write-Host "Chuong trinh dang chay."
Write-Host ""
Write-Host "Mo Chrome hoac Edge, dan dia chi nay vao thanh dia chi:"
Write-Host "  http://127.0.0.1:3789/api/health"
Write-Host ""
Write-Host 'Neu thay dong chu "status":"ok" la thanh cong.'
Write-Host ""
Write-Host "KHONG DONG cua so nay khi dang dung."
Write-Host "De tat: nhan Ctrl+C, roi chon Y neu hoi."
Write-Host ""

pnpm start:backend
Write-Host ""
Write-Host "Chuong trinh da dung."
exit $LASTEXITCODE