$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
. (Join-Path $PSScriptRoot "scripts\ensure-pnpm.ps1")

Write-Host "========================================"
Write-Host " Facebook Publisher - Khoi dong"
Write-Host "========================================"
Write-Host ""

if (-not (Test-PnpmReady)) {
    Write-Host "Chua co pnpm. Hay chay install.bat truoc."
    exit 1
}
Refresh-NodeToolPath

$server = Join-Path $PSScriptRoot "apps\backend\dist\server.js"
if (-not (Test-Path $server)) {
    Write-Host "Chua cai dat xong."
    Write-Host 'Hay chay file install.bat truoc, doi den khi bao "Cai dat xong".'
    exit 1
}

Write-Host "Chuong trinh dang chay."
Write-Host ""
Write-Host "Mo Chrome hoac Edge, dan dia chi nay vao thanh dia chi:"
$envPath = Join-Path $PSScriptRoot ".env"
$dataDir = if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA "FacebookPublisher" } else { Join-Path $PSScriptRoot ".data" }
$defaultCert = Join-Path $dataDir "certs\localhost.pem"
$useTls =
  ((Test-Path $envPath) -and ((Get-Content $envPath -Raw) -match "(?m)^TLS_CERT_PATH=")) -or
  ((Test-Path $defaultCert) -and (Test-Path (Join-Path $dataDir "certs\localhost-key.pem")))
if ($useTls) {
    Write-Host "  https://127.0.0.1:3789/api/health"
    Write-Host "  https://fb-publisher.lvh.me:3789/api/health"
    Write-Host "  (HTTPS local. Meta OAuth dung hostname fb-publisher.lvh.me, khong dung 127.0.0.1)"
} else {
    Write-Host "  http://127.0.0.1:3789/api/health"
}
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