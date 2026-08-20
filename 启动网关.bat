@echo off
chcp 65001 >nul
title cn-freellm gateway
cd /d "%~dp0"

if not exist "dist\index.js" (
  echo [cn-freellm] First run: installing dependencies and building...
  call npm install
  call npm run build
)

echo.
echo [cn-freellm] Starting gateway... browser will open http://127.0.0.1:3210
echo [cn-freellm] Close this window to STOP the service.
echo.

start "" cmd /c "timeout /t 3 /nobreak >nul & start http://127.0.0.1:3210"

call npm start

echo.
echo [cn-freellm] Service stopped.
pause
