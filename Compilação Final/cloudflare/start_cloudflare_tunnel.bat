@echo off
title Aion Classic - Cloudflare Tunnel Starter
echo =====================================================================
echo  LOST ACADEMY GROUP -- AION CLASSIC 5.0 CLOUDFLARE TUNNEL INITIALIZER
echo =====================================================================
echo.

where cloudflared >nul 2>nul
if %errorlevel% neq 0 (
    echo [INFO] Cloudflared CLI not found in PATH.
    echo [INFO] Downloading cloudflared.exe from Cloudflare official releases...
    powershell -Command "Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile 'cloudflared.exe'"
    set CF_BIN=.\cloudflared.exe
) else (
    set CF_BIN=cloudflared
)

echo.
echo [1] Checking local Aion Web Port at http://127.0.0.1:3000 ...
powershell -Command "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:3000/api/status' -UseBasicParsing -TimeoutSec 3; Write-Host '[OK] Local Aion Web Port is responding!' } catch { Write-Host '[WARN] Local Aion Web Port is not responding yet. Make sure it is running.' }"

echo.
echo [2] Starting secure Cloudflare Argo Tunnel...
echo Access URL will be printed below:
echo =====================================================================
%CF_BIN% tunnel --url http://127.0.0.1:3000
pause
