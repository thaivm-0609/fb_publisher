# Tao chung chi HTTPS local cho Meta OAuth (Facebook Login for Business bat buoc https).
# Meta Login tu choi IP 127.0.0.1 khi kiem tra App Domains — dung hostname fb-publisher.lvh.me
# (DNS cong khai tro ve 127.0.0.1, chi ban ghi A / IPv4).
$ErrorActionPreference = "Stop"

$MetaLocalHost = "fb-publisher.lvh.me"
$MetaRedirectUri = "https://${MetaLocalHost}:3789/api/auth/meta/callback"
$LarkRedirectUri = "https://127.0.0.1:3789/api/auth/lark/callback"

function Refresh-ToolPath {
    $env:PATH = @(
        "$env:LOCALAPPDATA\Microsoft\WinGet\Links",
        "$env:ProgramFiles\Git\usr\bin",
        $env:PATH
    ) -join ";"
}

function Find-Mkcert {
    Refresh-ToolPath
    $cmd = Get-Command mkcert -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    $winget = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Links\mkcert.exe"
    if (Test-Path $winget) { return $winget }
    return $null
}

function Invoke-MkcertSafe {
    param(
        [Parameter(Mandatory = $true)][string]$MkcertPath,
        [Parameter(Mandatory = $true)][string[]]$ArgumentList,
        [switch]$IgnoreExitCode
    )
    # mkcert in "CA already installed" ra stderr; PS 5.1 + $ErrorActionPreference Stop se coi do la loi.
    $prev = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    & $MkcertPath @ArgumentList 2>&1 | Out-Null
    $exit = $LASTEXITCODE
    $ErrorActionPreference = $prev
    if (-not $IgnoreExitCode -and $exit -ne 0) {
        Write-Host "mkcert that bai (ma thoat $exit)."
        exit 1
    }
}

function Set-EnvValue {
    param(
        [Parameter(Mandatory = $true)][string]$Content,
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][string]$Value
    )
    $line = "$Name=$Value"
    if ($Content -match "(?m)^$([regex]::Escape($Name))=") {
        return [regex]::Replace($Content, "(?m)^$([regex]::Escape($Name))=.*$", $line)
    }
    $trimmed = $Content.TrimEnd()
    if ($trimmed.Length -eq 0) { return "$line`r`n" }
    return "$trimmed`r`n$line`r`n"
}

function Ensure-HostsEntry {
    $hostsPath = Join-Path $env:SystemRoot "System32\drivers\etc\hosts"
    $entry = "127.0.0.1 $MetaLocalHost"
    try {
        $raw = ""
        if (Test-Path $hostsPath) {
            $raw = Get-Content $hostsPath -Raw -ErrorAction Stop
        }
        if ($raw -notmatch [regex]::Escape($MetaLocalHost)) {
            Add-Content -Path $hostsPath -Value "`r`n$entry" -Encoding ASCII -ErrorAction Stop
            Write-Host "Da them hosts: $entry"
        } else {
            Write-Host "Hosts da co $MetaLocalHost"
        }
    } catch {
        Write-Host "Khong ghi duoc file hosts (can quyen Administrator)."
        Write-Host "DNS $MetaLocalHost van tro ve 127.0.0.1 neu may co Internet."
        Write-Host "Neu trinh duyet khong mo duoc hostname, mo Notepad bang Run as administrator va them:"
        Write-Host "  $entry"
    }
}

$repoRoot = Split-Path -Parent $PSScriptRoot
$dataDir = if ($env:LOCALAPPDATA) {
    Join-Path $env:LOCALAPPDATA "FacebookPublisher"
} else {
    Join-Path $repoRoot ".data"
}
$certDir = Join-Path $dataDir "certs"
New-Item -ItemType Directory -Force -Path $certDir | Out-Null

$certFile = Join-Path $certDir "localhost.pem"
$keyFile = Join-Path $certDir "localhost-key.pem"

Write-Host "Thu muc chung chi: $certDir"
Write-Host "Hostname Meta OAuth: $MetaLocalHost"
Write-Host ""

Ensure-HostsEntry

$mkcertPath = Find-Mkcert
if ($mkcertPath) {
    Write-Host "Dang dung mkcert (trinh duyet tin cay, khuyen nghi)..."
    Invoke-MkcertSafe -MkcertPath $mkcertPath -ArgumentList @("-install") -IgnoreExitCode
    Invoke-MkcertSafe -MkcertPath $mkcertPath -ArgumentList @(
        "-cert-file", $certFile,
        "-key-file", $keyFile,
        "localhost", "127.0.0.1", "::1", $MetaLocalHost
    )
} else {
    Refresh-ToolPath
    $openssl = Get-Command openssl -ErrorAction SilentlyContinue
    if (-not $openssl) {
        Write-Host "Khong tim thay mkcert hoac openssl."
        Write-Host "1. Cai mkcert: winget install FiloSottile.mkcert"
        Write-Host "   (mo lai CMD/PowerShell, chay lai script nay)"
        Write-Host "2. Hoac cai Git for Windows (co openssl) roi chay lai."
        exit 1
    }
    Write-Host "Dang tao chung chi tu ky bang openssl..."
    Write-Host "Trinh duyet co the can chap nhan canh bao HTTPS mot lan khi dang nhap Facebook."
    $cnf = Join-Path $certDir "openssl-localhost.cnf"
    @"
[req]
distinguished_name = req_distinguished_name
x509_extensions = v3_req
prompt = no
[req_distinguished_name]
CN = $MetaLocalHost
[v3_req]
subjectAltName = @alt_names
[alt_names]
DNS.1 = localhost
DNS.2 = $MetaLocalHost
IP.1 = 127.0.0.1
"@ | Set-Content -Path $cnf -Encoding ASCII
    & openssl req -x509 -newkey rsa:2048 -nodes -days 825 `
        -keyout $keyFile -out $certFile `
        -config $cnf -extensions v3_req
    Remove-Item $cnf -ErrorAction SilentlyContinue
}

if (-not (Test-Path $certFile) -or -not (Test-Path $keyFile)) {
    Write-Host "Tao chung chi that bai."
    exit 1
}

$envFile = Join-Path $repoRoot ".env"
if (Test-Path $envFile) {
    $content = Get-Content $envFile -Raw
} else {
    $content = ""
    Write-Host "Da tao $envFile - hay them META_APP_ID / LARK_APP_ID vao file."
}

$content = Set-EnvValue -Content $content -Name "HOST" -Value "127.0.0.1"
$content = Set-EnvValue -Content $content -Name "TLS_CERT_PATH" -Value $certFile
$content = Set-EnvValue -Content $content -Name "TLS_KEY_PATH" -Value $keyFile
$content = Set-EnvValue -Content $content -Name "META_REDIRECT_URI" -Value $MetaRedirectUri
if ($content -notmatch "(?m)^LARK_REDIRECT_URI=") {
    $content = Set-EnvValue -Content $content -Name "LARK_REDIRECT_URI" -Value $LarkRedirectUri
}

Set-Content -Path $envFile -Value $content.TrimEnd() -Encoding ASCII
Add-Content -Path $envFile -Value "" -Encoding ASCII

Write-Host ""
Write-Host "Da ghi META_REDIRECT_URI=$MetaRedirectUri"
Write-Host ""
Write-Host "Xong. Tiep theo:"
Write-Host "1. Meta app -> App settings -> Basic:"
Write-Host "   App Domains: $MetaLocalHost"
Write-Host "   Website Site URL: https://${MetaLocalHost}:3789/"
Write-Host "2. Facebook Login for Business -> Valid OAuth Redirect URIs:"
Write-Host "   $MetaRedirectUri"
Write-Host "3. Lark Open Platform (neu dung): giu URL 127.0.0.1 neu Lark dang dung duoc."
Write-Host "4. Khoi dong lai start-backend.bat"
Write-Host "5. Mo health: https://${MetaLocalHost}:3789/api/health"
Write-Host "6. Extension -> Dashboard -> Dia chi backend: https://127.0.0.1:3789"
Write-Host "   (Luu va ket noi lai; doc pairing.txt neu can)"
