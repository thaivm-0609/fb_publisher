$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$env:PATH = @(
    "$env:ProgramFiles\nodejs",
    ${env:ProgramFiles(x86)} + "\nodejs",
    "$env:APPDATA\npm",
    "$env:LOCALAPPDATA\pnpm",
    $env:PATH
) -join ";"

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