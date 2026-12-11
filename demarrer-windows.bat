@echo off
REM Double-cliquez sur ce fichier pour démarrer Ma Boutique sous Windows.
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js n'est pas installe. Telechargez-le sur https://nodejs.org puis relancez ce fichier.
  pause
  exit /b 1
)
start "" http://localhost:3000
node server.js
pause
