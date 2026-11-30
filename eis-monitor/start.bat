@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo === EIS monitor (Комсомольск) ===
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [!] Node.js не найден.
  echo     Скачай LTS с https://nodejs.org и установи, потом снова запусти start.bat
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo Устанавливаю зависимости...
  call npm install
  if errorlevel 1 (
    echo Ошибка npm install
    pause
    exit /b 1
  )
)

if not exist ".env" (
  copy ".env.example" ".env" >nul
  echo Создан файл .env — ключи Telegram/почты можно дописать позже.
)

echo.
echo Запуск... Откроется браузер: http://127.0.0.1:8787
echo Окно не закрывай — пока оно открыто, монитор работает.
echo.

start "" "http://127.0.0.1:8787"
node src\index.js

pause
