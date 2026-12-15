@echo off
rem Starts the Zibo Copilot server (under keep-server.ps1, which restarts it if it stops; log in flights\server.log)
rem and the optional push-to-talk voice listener, then opens the app.
rem Start X-Plane yourself (11 or 12). Run from anywhere: paths are relative to this file.
start "Zibo Copilot" /min powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0keep-server.ps1"
start "Zibo Copilot voice" /min powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0voice-ptt.ps1"
timeout /t 3 /nobreak >nul
start "" http://localhost:8790/
