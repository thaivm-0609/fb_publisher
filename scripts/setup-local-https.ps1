# Tao chung chi HTTPS local cho Meta OAuth (Facebook Login for Business bat buoc https).
$ErrorActionPreference = "Stop"

function Invoke-MkcertSafe {
    param(
        [Parameter(Mandatory = $true)][string[]]$ArgumentList,
        [switch]$IgnoreExitCode
    )
    # mkcert in "CA already installed" ra stderr; PS 5.1 + $ErrorActionPreference Stop se coi do la loi.
    $prev = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    & mkcert @ArgumentList 2>&1 | Out-Null
    $exit = $LASTEXITCODE
    $ErrorActionPreference = $prev
    if (-not $IgnoreExitCode -and $exit -ne 0) {
        Write-Host "mkcert that bai (ma thoat $exit)."
        exit 1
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
Write-Host ""

$mkcert = Get-Command mkcert -ErrorAction SilentlyContinue
if ($mkcert) {
    Write-Host "Dang dung mkcert (trinh duyet tin cay, khuyen nghi)..."
    Invoke-MkcertSafe -ArgumentList @("-install") -IgnoreExitCode
    Invoke-MkcertSafe -ArgumentList @(
        "-cert-file", $certFile,
        "-key-file", $keyFile,
        "localhost", "127.0.0.1", "::1"
    )
} else {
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
CN = localhost
[v3_req]
subjectAltName = @alt_names
[alt_names]
DNS.1 = localhost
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
$lines = @(
    "",
    "# HTTPS local (Meta yeu cau https redirect) - them boi setup-local-https.ps1",
    "HOST=127.0.0.1",
    "TLS_CERT_PATH=$certFile",
    "TLS_KEY_PATH=$keyFile",
    "META_REDIRECT_URI=https://localhost:3789/api/auth/meta/callback",
    "LARK_REDIRECT_URI=https://localhost:3789/api/auth/lark/callback"
)

if (Test-Path $envFile) {
    $existing = Get-Content $envFile -Raw
    foreach ($name in @("TLS_CERT_PATH", "TLS_KEY_PATH", "META_REDIRECT_URI", "LARK_REDIRECT_URI")) {
        if ($existing -match "(?m)^$name=") {
            Write-Host "Bo qua $name (da co trong .env). Sua tay neu can:"
            Write-Host "  https://localhost:3789/api/auth/meta/callback"
            $lines = $lines | Where-Object { $_ -notmatch "^$name=" }
        }
    }
    Add-Content -Path $envFile -Value ($lines -join "`r`n")
} else {
    ($lines -join "`r`n") | Set-Content -Path $envFile -Encoding ASCII
    Write-Host "Da tao $envFile - hay them META_APP_ID / LARK_APP_ID vao file."
}

Write-Host ""
Write-Host "Xong. Tiep theo:"
Write-Host "1. Meta app -> Facebook Login for Business -> Valid OAuth Redirect URIs:"
Write-Host "   https://localhost:3789/api/auth/meta/callback"
Write-Host "2. Lark Open Platform (neu dung): them cung URL https neu Lark cho phep."
Write-Host "3. Khoi dong lai start-backend.bat"
Write-Host "4. Extension -> Dashboard -> Dia chi backend: https://localhost:3789"
Write-Host "   (Luu va ket noi lai; doc pairing.txt neu can)"