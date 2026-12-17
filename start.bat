@echo off
rem Double-click to start All Floors AI and open the studio in your browser.
rem Keep the window open while you use it; press Ctrl+C in it to stop the app.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
if errorlevel 1 pause
