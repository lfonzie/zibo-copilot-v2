@echo off
rem Double-click to start the Zibo Copilot on Windows.
rem The first time it downloads Node.js into this folder if the PC does not have it, and adds a desktop shortcut.
rem Then it starts the server (and starts it again if it stops), the push-to-talk voice listener, and opens the app.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\setup.ps1"
rem exit code 2: the copilot is already running, so only open the app
if %errorlevel% equ 2 (
  start "" http://localhost:8790/
  exit /b 0
)
if errorlevel 1 (
  echo.
  echo The copilot could not start: see the message above.
  pause
  exit /b 1
)
call "%~dp0scripts\windows\start.cmd"
