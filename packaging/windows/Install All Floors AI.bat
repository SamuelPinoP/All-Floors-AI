@echo off
rem Install the portable studio for this Windows user.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install All Floors AI.ps1" %*
if errorlevel 1 pause
