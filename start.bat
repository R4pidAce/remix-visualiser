@echo off
title Remix Visualiser
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is needed to run this app. Install it from https://nodejs.org then try again.
  pause
  exit /b 1
)
node serve.js --open
pause
