@echo off
rem Starts the copilot server (if not running), X-Plane 11 and opens the copilot page.
powershell -NoProfile -Command "if (-not (Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object CommandLine -match 'copiloto\\server.cjs')) { Start-Process node -ArgumentList 'C:\X-Plane-tools\copiloto\server.cjs' -WorkingDirectory 'C:\X-Plane-tools\copiloto' -WindowStyle Hidden }"
powershell -NoProfile -Command "if (-not (Get-Process X-Plane -ErrorAction SilentlyContinue)) { Start-Process 'C:\X-Plane 11\X-Plane.exe' -WorkingDirectory 'C:\X-Plane 11' }"
powershell -NoProfile -Command "if (-not (Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object CommandLine -match 'voz-pc.ps1')) { Start-Process powershell -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','C:\X-Plane-tools\copiloto\voz-pc.ps1' -WindowStyle Minimized }"
timeout /t 3 /nobreak >nul
start "" http://localhost:8790/
