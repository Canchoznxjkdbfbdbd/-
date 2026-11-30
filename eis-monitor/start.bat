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
echo Starting server at http://127.0.0.1:8787
echo Keep this window OPEN.
echo.

rem Open browser a few seconds after server starts (new window)
start /b cmd /c "timeout /t 4 /nobreak >nul & start http://127.0.0.1:8787/?v=%RANDOM%"

node src\index.js
echo.
echo Server stopped.
pause
