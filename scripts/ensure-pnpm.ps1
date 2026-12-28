# Dam bao lenh pnpm co trong PATH (Node 20-24: corepack kem theo; Node 25+: cai qua npm).
$script:PnpmVersion = "9.15.0"

function Refresh-NodeToolPath {
    $env:PATH = @(
        "$env:ProgramFiles\nodejs",
        ${env:ProgramFiles(x86)} + "\nodejs",
        "$env:APPDATA\npm",
        "$env:LOCALAPPDATA\pnpm",
        $env:PATH
    ) -join ";"
}

function Test-PnpmReady {
    Refresh-NodeToolPath
    return [bool](Get-Command pnpm -ErrorAction SilentlyContinue)
}

function Ensure-Pnpm {
    if (Test-PnpmReady) { return }

    $bundledCorepack = Join-Path $env:ProgramFiles "nodejs\corepack.cmd"
    if (Test-Path $bundledCorepack) {
        Write-Host "Dang bat pnpm qua corepack (kem theo Node.js)..."
        & $bundledCorepack enable | Out-Null
        & $bundledCorepack prepare "pnpm@$script:PnpmVersion" --activate
        if (Test-PnpmReady) { return }
    }

    $globalCorepack = Get-Command corepack -ErrorAction SilentlyContinue
    if ($globalCorepack) {
        Write-Host "Dang bat pnpm qua corepack..."
        & $globalCorepack.Source enable | Out-Null
        & $globalCorepack.Source prepare "pnpm@$script:PnpmVersion" --activate
        if (Test-PnpmReady) { return }
    }

    $nodeMajor = 0
    if (Get-Command node -ErrorAction SilentlyContinue) {
        if ($v = node -p "parseInt(process.versions.node.split('.')[0],10)" 2>$null) {
            $nodeMajor = [int]$v
        }
    }

    if ($nodeMajor -ge 25) {
        Write-Host "Node $nodeMajor khong kem corepack. Dang cai corepack qua npm..."
    } else {
        Write-Host "Khong tim thay corepack. Dang cai qua npm..."
    }

    npm uninstall -g yarn pnpm 2>$null | Out-Null
    npm install -g corepack@0.37.0
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Khong cai duoc corepack, thu cai truc tiep pnpm@$script:PnpmVersion..."
        npm install -g "pnpm@$script:PnpmVersion"
        if ($LASTEXITCODE -ne 0) {
            Write-Host "Loi cai pnpm. Kiem tra quyen Administrator hoac mang."
            exit 1
        }
        if (Test-PnpmReady) { return }
        Write-Host "Da cai pnpm nhung chua thay trong PATH. Mo lai cua so roi chay lai."
        exit 1
    }

    Refresh-NodeToolPath
    if (-not (Get-Command corepack -ErrorAction SilentlyContinue)) {
        Write-Host "corepack da cai nhung chua co trong PATH. Thu: npm install -g pnpm@$script:PnpmVersion"
        npm install -g "pnpm@$script:PnpmVersion"
        if (-not (Test-PnpmReady)) { exit 1 }
        return
    }

    corepack enable | Out-Null
    corepack prepare "pnpm@$script:PnpmVersion" --activate
    if (-not (Test-PnpmReady)) {
        Write-Host "Loi kich hoat pnpm. Thu: npm install -g pnpm@$script:PnpmVersion"
        npm install -g "pnpm@$script:PnpmVersion"
        if (-not (Test-PnpmReady)) { exit 1 }
    }
}