@echo off
REM ============================================================
REM  FINEX Indonesia Trader - MT5 Bridge launcher (Windows)
REM  Auto-installs dependencies if missing, then starts the
REM  FastAPI bridge on http://0.0.0.0:8787
REM ============================================================
setlocal

cd /d "%~dp0"

REM --- Python check ---
where python >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Python not found in PATH. Install Python 3.10+ (64-bit) from https://www.python.org/downloads/windows/
  pause
  exit /b 1
)

REM --- MT5 credentials (edit these or set system env vars) ---
if "%MT5_LOGIN%"==""     set MT5_LOGIN=your-finex-indonesia-login
if "%MT5_PASSWORD%"==""  set MT5_PASSWORD=your-password
if "%MT5_SERVER%"==""    set MT5_SERVER=Finex-indo
if "%MT5_PATH%"==""      set MT5_PATH=C:\Program Files\Finex Indonesia MT5\terminal64.exe

REM --- Install / upgrade dependencies ---
echo [1/2] Installing dependencies...
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
if errorlevel 1 (
  echo [ERROR] Dependency install failed.
  pause
  exit /b 1
)

echo.
echo [2/2] Starting MT5 bridge on http://0.0.0.0:8787 ...
echo       MT5 login:   %MT5_LOGIN%
echo       MT5 server:  %MT5_SERVER%
echo       MT5 path:    %MT5_PATH%
echo.
echo Keep this window open while trading. Press Ctrl+C to stop.
echo.

REM --- Run (auto-restart on file change) ---
python -m uvicorn mt5_bridge:app --host 0.0.0.0 --port 8787 --reload

endlocal
