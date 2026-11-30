@echo off
rem Double-click this file to start the MicroJail UI and open it in your browser.
title MicroJail UI
cd /d "%~dp0"
python --version >nul 2>nul
if %errorlevel%==0 (
  python serve.py --open
  goto :end
)
py --version >nul 2>nul
if %errorlevel%==0 (
  py serve.py --open
  goto :end
)
echo.
echo Python is not installed on this computer.
echo Install it from https://www.python.org/downloads/ and tick "Add python.exe to PATH",
echo then double-click START-HERE.bat again.
echo.
:end
pause
