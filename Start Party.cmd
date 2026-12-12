@echo off
setlocal
cd /d "%~dp0"
set "runtime=%~dp0.runtime\node.exe"
if not exist "%runtime%" set "runtime=node.exe"
"%runtime%" --disable-warning=ExperimentalWarning "party\start.mjs" %*
if errorlevel 1 (
  echo Launch failed. Use the bundled Windows release or install Node.js 24.
  if not "%SPLIT_NO_PAUSE%"=="1" pause
  exit /b 1
)
