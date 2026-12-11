
@echo off
cls
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo Creating virtual environment...
    py -3 -m venv .venv
    if errorlevel 1 goto error
)

echo Installing requirements...
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 goto error

echo.
echo Starting Anonymous Inspector Agent...
".venv\Scripts\python.exe" run.py

echo.
echo Agent stopped.
pause
exit /b 0

:error
echo.
echo An error occurred. Check the messages above.
pause
exit /b 1
