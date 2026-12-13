@echo off
rem Starts the Zibo Copilot server and the optional push-to-talk voice listener, then opens the app.
rem Start X-Plane yourself (11 or 12). Run from anywhere: paths are relative to this file.
set ROOT=%~dp0..\..
start "Zibo Copilot" /min node "%ROOT%\src\server.cjs"
start "Zibo Copilot voice" /min powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0voice-ptt.ps1"
timeout /t 3 /nobreak >nul
start "" http://localhost:8790/
