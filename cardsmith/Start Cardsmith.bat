@echo off
rem Double-click to run Cardsmith on its own (Windows). Needs Node.js 18 or newer.
cd /d "%~dp0"
if not exist "standalone\serve.mjs" (
  echo Unzip the whole folder first ^(right-click the .zip, Extract All^), then double-click this file in the unzipped folder.
  pause
  exit /b 1
)
where node >nul 2>nul
if errorlevel 1 (
  echo Cardsmith needs Node.js. Install it from https://nodejs.org ^(the LTS version^), then double-click this file again.
  pause
  exit /b 1
)
node -e "process.exit(+(process.versions.node.split('.')[0]<18))"
if errorlevel 1 (
  echo This Node.js is too old. Install the LTS version from https://nodejs.org, then double-click this file again.
  pause
  exit /b 1
)
node standalone\serve.mjs
pause
