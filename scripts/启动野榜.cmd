@echo off
setlocal
cd /d "%~dp0"
set "HOSTNAME=127.0.0.1"
if not defined PORT set "PORT=31111"
echo WildBench-AA - open http://localhost:%PORT%/builder in your browser.
echo Press Ctrl+C to stop the local server.
"%~dp0runtime\node.exe" "%~dp0server.js"
if errorlevel 1 pause
