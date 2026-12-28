$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
. (Join-Path $PSScriptRoot "scripts\ensure-pnpm.ps1")

if (-not (Test-PnpmReady)) {
    Write-Host "Chua co pnpm. Hay chay install.bat truoc."
    exit 1
}
Refresh-NodeToolPath

Write-Host "Dang bien dich tien ich Chrome..."
pnpm --filter @facebook-publisher/shared build
if ($LASTEXITCODE -ne 0) { Write-Host "Loi. Hay chay install.bat truoc."; exit 1 }

pnpm --filter @facebook-publisher/extension build
if ($LASTEXITCODE -ne 0) { Write-Host "Bien dich extension that bai."; exit 1 }

Write-Host ""
Write-Host "Xong. Trong Chrome mo chrome://extensions"
Write-Host "Bat Developer mode, Load unpacked, chon thu muc:"
Write-Host "  $(Join-Path $PSScriptRoot 'apps\extension\.output\chrome-mv3')"
exit 0