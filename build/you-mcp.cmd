@echo off
setlocal
set "SCRIPT_DIR=%~dp0"
set "ELECTRON_RUN_AS_NODE=1"
if exist "%SCRIPT_DIR%app.asar" (
  "%SCRIPT_DIR%..\YOU.exe" "%SCRIPT_DIR%app.asar\dist-electron\electron\mcpStdio.js" %*
) else (
  "%SCRIPT_DIR%..\YOU.exe" "%SCRIPT_DIR%app\dist-electron\electron\mcpStdio.js" %*
)
