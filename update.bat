@echo off
rem OUTLAWS Auto-Clicker - gets the latest code from GitHub.
rem Everything below sits in one block, so Windows reads it all before it starts.
rem That matters because the pull may replace this very file while it runs.
cd /d "%~dp0"
(
  where git >nul 2>nul
  if errorlevel 1 (
    echo Git is not installed. Get it from https://git-scm.com
  ) else (
    echo Getting the latest code from GitHub...
    echo.
    git pull --ff-only
    if errorlevel 1 (
      echo.
      echo Update failed. Your files were not changed. The reason is shown above.
    ) else (
      echo.
      echo Done. This folder now has:
      findstr /r /c:"^  .version." manifest.json
      echo.
      echo If anything changed, open chrome://extensions or edge://extensions
      echo and press the reload arrow on the OUTLAWS card.
    )
  )
  echo.
  pause
  exit /b
)
