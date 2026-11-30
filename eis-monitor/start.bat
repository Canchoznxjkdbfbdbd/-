@echo off
cd /d "%~dp0"
echo === EIS monitor ===
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: Node.js not found. Install from https://nodejs.org
  pause
  exit /b 1
)

echo Node OK
node -v
echo.

echo Installing dependencies (npm install)...
call npm install
if errorlevel 1 (
  echo ERROR: npm install failed
  pause
  exit /b 1
)

if not exist ".env" (
  copy /Y ".env.example" ".env" >nul
)

echo.
echo Starting server...
echo Open browser: http://127.0.0.1:8787
echo Keep this window OPEN.
echo.

start "" "http://127.0.0.1:8787"
node src\index.js
echo.
echo Server stopped.
pause
