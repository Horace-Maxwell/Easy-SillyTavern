@echo off
rem Double-click to run Cardsmith on its own (Windows). Needs Node.js 18 or newer.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Cardsmith needs Node.js. Install it from https://nodejs.org ^(the LTS version^), then double-click this file again.
  pause
  exit /b 1
)
node standalone\serve.mjs
pause
