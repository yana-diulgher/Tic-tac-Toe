$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot 'back-end')
if (-not (Test-Path '.\.venv\Scripts\python.exe')) { python -m venv .venv; if ($LASTEXITCODE -ne 0) { throw 'venv failed' } }
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
if ($LASTEXITCODE -ne 0) { throw 'Dependency install failed' }
$env:HTTPS = '0'
$env:TTT_HOST = '0.0.0.0'
$env:TTT_PUBLIC_HTTPS = '0'
Write-Host 'Development server only. Use test accounts. Phone and PC must be on the same Wi-Fi.'
Get-NetIPAddress -AddressFamily IPv4 | Where-Object {$_.IPAddress -match '^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)'} | ForEach-Object { Write-Host ('http://' + $_.IPAddress + ':4000') }
& .\.venv\Scripts\python.exe app.py
