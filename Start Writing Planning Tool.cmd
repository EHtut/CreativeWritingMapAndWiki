@echo off
title Writing Planning Tool
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js is not installed, and the app needs it to run.
  echo   Install the LTS version from https://nodejs.org, then double-click this file again.
  echo.
  pause
  exit /b 1
)
node app\server.js --open
echo.
pause
