<#
.SYNOPSIS
  Safe local demo launcher for Project Unheard (Windows PowerShell 5.1+).

.DESCRIPTION
  Checks prerequisites, verifies port availability, confirms offline translation
  defaults, and starts only Project Unheard's own local processes:
    - In-memory live relay (offline phrasebook-only by default)
    - Vite production preview
    - Optional local INCLUDE ISL recognizer (only with -EnableInclude)

  This script NEVER terminates unrelated processes and NEVER installs system
  dependencies (such as winget packages, pip packages, or npm packages)
  automatically. Missing prerequisites are reported with exact setup commands.

.EXAMPLE
  .\scripts\start-demo.ps1 -CheckOnly
  .\scripts\start-demo.ps1
  .\scripts\start-demo.ps1 -EnableInclude -PythonExe .\.venv-include\Scripts\python.exe -CheckpointPath .\augs_transformer.pth
#>
param(
  [switch]$EnableInclude,
  [switch]$CheckOnly,
  [int]$RelayPort = 8787,
  [int]$PreviewPort = 4173,
  [int]$IncludePort = 8791,
  [string]$PythonExe = "",
  [string]$CheckpointPath = "",
  [string]$Session = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($Session)) {
  $alphabet = "abcdefghjkmnpqrstvwxyz23456789"
  $bytes = New-Object byte[] 12
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($bytes)
  } finally {
    $rng.Dispose()
  }
  $chars = -join ($bytes | ForEach-Object { $alphabet[$_ % $alphabet.Length] })
  $Session = "u-$($chars.Substring(0,4))-$($chars.Substring(4,4))-$($chars.Substring(8,4))"
}

$ExpectedSha256 = "13fc65e0a4c15baff3285b533fc90299a44546f41b548531dfe7494a636b3215"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Issues = New-Object System.Collections.Generic.List[string]

function Test-LocalPortFree {
  param([int]$Port)
  $listener = $null
  try {
    $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
    $listener.Start()
    return $true
  } catch {
    return $false
  } finally {
    if ($listener) {
      try { $listener.Stop() } catch {}
    }
  }
}

Write-Host "=== Project Unheard Local Demo Prerequisite Check ===" -ForegroundColor Cyan
Write-Host "Repository: $RepoRoot"
Write-Host "Mode: $(if ($EnableInclude) { 'Combined (Relay + Preview + Experimental Local INCLUDE)' } else { 'Core (Relay + Preview, no Python required)' })"
Write-Host "Translation: offline phrasebook-only default (no external calls)"
Write-Host ""

# 1. Node.js & npm
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$npmCmd = Get-Command npm -ErrorAction SilentlyContinue
if (-not $nodeCmd -or -not $npmCmd) {
  $Issues.Add("Node.js / npm not found on PATH. Install Node.js 20+ LTS before running.")
} else {
  $nodeVer = (& node -v).Trim()
  Write-Host "[OK] Node.js $nodeVer" -ForegroundColor Green
}

# 2. Locked npm dependencies
$nodeModulesPath = Join-Path $RepoRoot "node_modules"
if (-not (Test-Path $nodeModulesPath)) {
  $Issues.Add("node_modules is missing. Run 'npm ci' in $RepoRoot first.")
} else {
  Write-Host "[OK] node_modules present" -ForegroundColor Green
}

# 3. Port checks (never kills existing owners)
if (-not (Test-LocalPortFree -Port $RelayPort)) {
  $Issues.Add("Port $RelayPort is already in use. Re-run with -RelayPort <free-port>.")
} else {
  Write-Host "[OK] Relay port $RelayPort is available" -ForegroundColor Green
}

if (-not (Test-LocalPortFree -Port $PreviewPort)) {
  $Issues.Add("Port $PreviewPort is already in use. Re-run with -PreviewPort <free-port>.")
} else {
  Write-Host "[OK] Preview port $PreviewPort is available" -ForegroundColor Green
}

# 4. Optional INCLUDE checks
$ResolvedPython = $null
$ResolvedCheckpoint = $null
if ($EnableInclude) {
  if (-not (Test-LocalPortFree -Port $IncludePort)) {
    $Issues.Add("Port $IncludePort is already in use. Re-run with -IncludePort <free-port>.")
  } else {
    Write-Host "[OK] INCLUDE port $IncludePort is available" -ForegroundColor Green
  }

  if ([string]::IsNullOrWhiteSpace($PythonExe)) {
    $defaultVenvPy = Join-Path $RepoRoot ".venv-include\Scripts\python.exe"
    if (Test-Path $defaultVenvPy) {
      $ResolvedPython = $defaultVenvPy
    }
  } elseif (Test-Path $PythonExe) {
    $ResolvedPython = (Resolve-Path $PythonExe).Path
  }

  if (-not $ResolvedPython) {
    $Issues.Add("Python 3.12 virtual environment not found. Create one per server/include_isl/README.md or pass -PythonExe <path>.")
  } else {
    $pyCheck = & $ResolvedPython -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')" 2>&1
    if ($LASTEXITCODE -ne 0 -or ($pyCheck.Trim() -ne "3.12")) {
      $Issues.Add("Expected Python 3.12 at '$ResolvedPython', got '$pyCheck'.")
    } else {
      Write-Host "[OK] Python 3.12 at $ResolvedPython" -ForegroundColor Green
      $impOut = & $ResolvedPython -c "import numpy, scipy, cv2, mediapipe, jax; print('IMPORTS_OK')" 2>&1
      if ($LASTEXITCODE -ne 0) {
        $Issues.Add("Python dependency import failed ($impOut). Install requirements.txt in the venv; on Windows DLL errors, install Microsoft.VCRedist.2015+.x64 manually.")
      } else {
        Write-Host "[OK] Python INCLUDE dependencies import cleanly" -ForegroundColor Green
      }
    }
  }

  if ([string]::IsNullOrWhiteSpace($CheckpointPath)) {
    if (-not [string]::IsNullOrWhiteSpace($env:INCLUDE_CHECKPOINT)) {
      $CheckpointPath = $env:INCLUDE_CHECKPOINT
    } else {
      $CheckpointPath = Join-Path $RepoRoot "server\include_isl\augs_transformer.pth"
    }
  }
  if (-not (Test-Path $CheckpointPath)) {
    $Issues.Add("INCLUDE checkpoint not found at '$CheckpointPath'. Download augs_transformer.pth per server/include_isl/README.md or pass -CheckpointPath <path>.")
  } else {
    $ResolvedCheckpoint = (Resolve-Path $CheckpointPath).Path
    $actualHash = (Get-FileHash -Algorithm SHA256 -Path $ResolvedCheckpoint).Hash.ToLowerInvariant()
    if ($actualHash -ne $ExpectedSha256) {
      $Issues.Add("Checkpoint SHA-256 mismatch at '$ResolvedCheckpoint'. Expected $ExpectedSha256, got $actualHash.")
    } else {
      Write-Host "[OK] Official INCLUDE checkpoint SHA-256 verified" -ForegroundColor Green
    }
  }
}

if ($Issues.Count -gt 0) {
  Write-Host ""
  Write-Host "Prerequisite check failed:" -ForegroundColor Red
  foreach ($item in $Issues) {
    Write-Host "  - $item" -ForegroundColor Yellow
  }
  exit 1
}

if ($CheckOnly) {
  Write-Host ""
  Write-Host "All prerequisites passed (-CheckOnly set; no servers started)." -ForegroundColor Green
  exit 0
}

# Build frontend matching the requested INCLUDE feature flag
Write-Host ""
Write-Host "Building frontend (VITE_INCLUDE_LOCAL=$(if ($EnableInclude) { 'true' } else { 'false' }))..." -ForegroundColor Cyan
Push-Location $RepoRoot
try {
  $prevFlag = $env:VITE_INCLUDE_LOCAL
  if ($EnableInclude) {
    $env:VITE_INCLUDE_LOCAL = "true"
  } else {
    Remove-Item Env:VITE_INCLUDE_LOCAL -ErrorAction SilentlyContinue
  }
  & npm run build
  if ($LASTEXITCODE -ne 0) {
    throw "npm run build failed with exit code $LASTEXITCODE"
  }
} finally {
  if ($null -eq $prevFlag) {
    Remove-Item Env:VITE_INCLUDE_LOCAL -ErrorAction SilentlyContinue
  } else {
    $env:VITE_INCLUDE_LOCAL = $prevFlag
  }
  Pop-Location
}

$Started = New-Object System.Collections.Generic.List[System.Diagnostics.Process]

try {
  # Start live relay (explicitly keeping offline default; never enables external translation)
  $relayCmd = "`$env:RELAY_PORT='$RelayPort'; node `"$RepoRoot\server\relayServer.mjs`""
  $relayProc = Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoProfile", "-Command", $relayCmd) -WorkingDirectory $RepoRoot -PassThru -WindowStyle Hidden
  $Started.Add($relayProc)

  if ($EnableInclude) {
    $incCmd = "`$env:INCLUDE_PORT='$IncludePort'; `$env:INCLUDE_CHECKPOINT='$ResolvedCheckpoint'; & `"$ResolvedPython`" `"$RepoRoot\server\include_isl\server.py`""
    $incProc = Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoProfile", "-Command", $incCmd) -WorkingDirectory $RepoRoot -PassThru -WindowStyle Hidden
    $Started.Add($incProc)
  }

  $prevCmd = "`$env:RELAY_PORT='$RelayPort'; `$env:INCLUDE_PORT='$IncludePort'; npm run preview -- --host 127.0.0.1 --port $PreviewPort --strictPort"
  $prevProc = Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoProfile", "-Command", $prevCmd) -WorkingDirectory $RepoRoot -PassThru -WindowStyle Hidden
  $Started.Add($prevProc)

  Write-Host ""
  Write-Host "Project Unheard demo services started:" -ForegroundColor Green
  Write-Host "  Visitor:  http://127.0.0.1:$PreviewPort/?session=$Session"
  Write-Host "  Worker:   http://127.0.0.1:$PreviewPort/worker?session=$Session"
  Write-Host "  Practice: http://127.0.0.1:$PreviewPort/practice"
  Write-Host "  Health:   http://127.0.0.1:$PreviewPort/api/health"
  if ($EnableInclude) {
    Write-Host "  INCLUDE:  http://127.0.0.1:$PreviewPort/include-local/health"
  }
  Write-Host ""
  Write-Host "Press Ctrl+C to stop only the Unheard processes started by this script." -ForegroundColor Cyan

  while ($true) {
    Start-Sleep -Seconds 1
  }
} finally {
  Write-Host ""
  Write-Host "Stopping Project Unheard processes started by this script..." -ForegroundColor Yellow
  foreach ($proc in $Started) {
    if ($proc -and -not $proc.HasExited) {
      try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch {}
    }
  }
}
