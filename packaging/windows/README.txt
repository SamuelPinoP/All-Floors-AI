All Floors AI - portable Windows x64

1. Extract the entire ZIP to a folder you can write to.
2. Double-click start.bat to open the studio in your browser.
3. Keep the window open while using the studio. Close it to stop the app.

No system Python, Node.js or administrator rights are needed.
The studio works without a model using its labelled deterministic planner.
The optional local model is not included in this package.

To add a Start menu shortcut for this Windows user, run this command
from the extracted folder in PowerShell:

  .\start.bat -CreateShortcut

Projects are stored in backend\data inside this folder. Runtime logs are
stored in .runtime\logs. Back up your projects before removing the folder.
To uninstall, remove the shortcut from the Start menu and delete this folder
when you no longer need its projects.
