$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot 'desktop')
npm ci
if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' }
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Windows build failed' }
Write-Host 'Windows installer: desktop\dist\Tic-Tac-Toe-Setup-1.2.0.exe'
