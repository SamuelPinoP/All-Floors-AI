using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32;

// Where the studio goes: its folder and the folders that get an icon.
internal sealed class InstallTarget
{
    internal const string Name = "All Floors AI";
    internal const string Launcher = Name + ".exe";
    // Everything setup has ever installed. Worlds (backend\data), the local model and
    // settings (.runtime) are not here, so no installation touches them.
    internal static readonly string[] Owned = {
        "python", "backend\\app", "frontend\\dist", "licenses", "LICENSE", "README.txt", "start.bat", "start.ps1",
        "Create Start Menu Shortcut.ps1", "Install All Floors AI.bat", "Install All Floors AI.ps1", Launcher,
        "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll"
    };
    internal string Folder;
    internal string Desktop;
    internal string StartMenu;

    internal static InstallTarget ForCurrentUser()
    {
        InstallTarget target = new InstallTarget();
        target.Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Name);
        target.Desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        target.StartMenu = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
        return target;
    }

    // Setup replaces files, so it only works in a folder that is new, empty or its own.
    // Anything else the person picks, like Documents, gets a folder inside it.
    internal static string Resolve(string chosen)
    {
        if (String.IsNullOrWhiteSpace(chosen)) throw new ArgumentException("Choose a folder for the studio.");
        string folder = Path.GetFullPath(chosen.Trim()).TrimEnd(Path.DirectorySeparatorChar);
        bool drive = Path.GetDirectoryName(folder) == null;
        if (!drive && (!Directory.Exists(folder) || IsStudio(folder) ||
            Directory.GetFileSystemEntries(folder).Length == 0)) return folder;
        string inside = Path.Combine(folder + Path.DirectorySeparatorChar, Name);
        if (!Directory.Exists(inside) || IsStudio(inside) || Directory.GetFileSystemEntries(inside).Length == 0) return inside;
        throw new IOException("That folder is used by something else. Choose another one.");
    }

    // True for a working copy, for one that stopped halfway and for the worlds an
    // uninstall left behind. A source checkout has the same folders and isn't one.
    internal static bool IsStudio(string folder)
    {
        if (Directory.Exists(Path.Combine(folder, ".git")) || File.Exists(Path.Combine(folder, "AGENTS.md"))) return false;
        return File.Exists(Path.Combine(folder, Launcher)) ||
            File.Exists(Path.Combine(folder, "python", "python.exe")) ||
            Directory.Exists(Path.Combine(folder, "backend", "app")) ||
            Directory.Exists(Path.Combine(folder, "backend", "data")) ||
            Directory.Exists(Path.Combine(folder, ".runtime"));
    }

    internal bool HasStudio { get { return File.Exists(Path.Combine(Folder, "python", "python.exe")); } }

    internal string Worlds { get { return Path.Combine(Folder, "backend", "data"); } }

    internal bool HasWorlds { get { return Directory.Exists(Worlds) && Directory.GetFileSystemEntries(Worlds).Length > 0; } }

    // An icon that already exists is pointed at this copy. A blocked folder doesn't undo
    // the installation: the caller gets the reason and the other icon is still made.
    internal Exception CreateShortcuts()
    {
        Exception problem = null;
        foreach (string place in new string[] { StartMenu, Desktop })
        {
            try { Shortcut.Save(Path.Combine(place, Name + ".lnk"), Path.Combine(Folder, Launcher), Folder); }
            catch (Exception error) { problem = error; }
        }
        return problem;
    }

    // Icons that open another copy of the studio stay.
    internal void RemoveShortcuts()
    {
        foreach (string place in new string[] { StartMenu, Desktop })
        {
            string shortcut = Path.Combine(place, Name + ".lnk");
            if (File.Exists(shortcut) && SamePath(Shortcut.Program(shortcut), Path.Combine(Folder, Launcher))) File.Delete(shortcut);
        }
    }

    private const string InstalledApps = "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\";
    private const string AppKey = "AllFloorsAI";

    // Settings > Apps > Installed apps shows this, with its Uninstall button.
    internal void Register()
    {
        string program = Path.Combine(Folder, Launcher);
        long size = 0;
        foreach (string item in Owned) size += SizeOf(Path.Combine(Folder, item));
        using (RegistryKey key = Registry.CurrentUser.CreateSubKey(InstalledApps + AppKey))
        {
            key.SetValue("DisplayName", Name);
            key.SetValue("DisplayVersion", FileVersionInfo.GetVersionInfo(program).ProductVersion);
            key.SetValue("DisplayIcon", program + ",0");
            key.SetValue("Publisher", "All Floors AI");
            key.SetValue("URLInfoAbout", "https://github.com/SamuelPinoP/All-Floors-AI");
            key.SetValue("InstallLocation", Folder);
            key.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd", CultureInfo.InvariantCulture));
            key.SetValue("UninstallString", "\"" + program + "\" --uninstall");
            key.SetValue("QuietUninstallString", "\"" + program + "\" --uninstall --quiet");
            key.SetValue("EstimatedSize", (int)(size >> 10), RegistryValueKind.DWord);
            key.SetValue("NoModify", 1, RegistryValueKind.DWord);
            key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
        }
    }

    internal void Unregister()
    {
        using (RegistryKey key = Registry.CurrentUser.OpenSubKey(InstalledApps + AppKey))
            if (key == null || !SamePath(key.GetValue("InstallLocation") as string, Folder)) return;
        Registry.CurrentUser.DeleteSubKeyTree(InstalledApps + AppKey, false);
    }

    private static bool SamePath(string one, string other)
    {
        if (String.IsNullOrEmpty(one)) return false;
        return String.Equals(Path.GetFullPath(one).TrimEnd('\\'), Path.GetFullPath(other).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);
    }

    private static long SizeOf(string path)
    {
        if (File.Exists(path)) return new FileInfo(path).Length;
        long size = 0;
        if (Directory.Exists(path))
            foreach (string file in Directory.GetFiles(path, "*", SearchOption.AllDirectories)) size += new FileInfo(file).Length;
        return size;
    }

    internal Process Launch()
    {
        ProcessStartInfo start = new ProcessStartInfo(Path.Combine(Folder, Launcher));
        start.UseShellExecute = true;
        start.WorkingDirectory = Folder;
        return Process.Start(start);
    }
}

// The studio, its local service and its local model, when they run from one folder.
internal static class RunningStudio
{
    private static List<Process> Find(string folder)
    {
        List<Process> found = new List<Process>();
        string prefix = folder.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        foreach (string name in new string[] { InstallTarget.Name, "python", "llama-server" })
            foreach (Process process in Process.GetProcessesByName(name))
            {
                bool ours = false;
                try { ours = process.MainModule.FileName.StartsWith(prefix, StringComparison.OrdinalIgnoreCase); }
                catch (Win32Exception) { }
                catch (InvalidOperationException) { }
                if (ours) found.Add(process);
                else process.Dispose();
            }
        return found;
    }

    internal static bool IsOpen(string folder)
    {
        List<Process> running = Find(folder);
        foreach (Process process in running) process.Dispose();
        return running.Count > 0;
    }

    // Closing the window lets the studio stop its own service. What is left after
    // 25 seconds is ended, or its files could not be replaced.
    internal static void Close(string folder)
    {
        foreach (Process process in Find(folder)) using (process)
        {
            try { process.CloseMainWindow(); }
            catch (InvalidOperationException) { }
        }
        for (int i = 0; i < 100 && IsOpen(folder); i++) Thread.Sleep(250);
        foreach (Process process in Find(folder)) using (process)
        {
            try { process.Kill(); process.WaitForExit(5000); }
            catch (Win32Exception) { }
            catch (InvalidOperationException) { }
        }
    }
}

// Windows' own shortcut interface. The scripting one fails on user names outside the PC's code page.
internal static class Shortcut
{
    [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
    private class ShellLink { }

    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
    private interface IShellLink
    {
        void GetPath([MarshalAs(UnmanagedType.LPWStr)] StringBuilder file, int length, IntPtr data, uint flags);
        void GetIDList(out IntPtr list);
        void SetIDList(IntPtr list);
        void GetDescription([MarshalAs(UnmanagedType.LPWStr)] StringBuilder text, int length);
        void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string text);
        void GetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] StringBuilder folder, int length);
        void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string folder);
        void GetArguments([MarshalAs(UnmanagedType.LPWStr)] StringBuilder arguments, int length);
        void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string arguments);
        void GetHotkey(out short key);
        void SetHotkey(short key);
        void GetShowCmd(out int command);
        void SetShowCmd(int command);
        void GetIconLocation([MarshalAs(UnmanagedType.LPWStr)] StringBuilder file, int length, out int index);
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string file, int index);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string file, uint reserved);
        void Resolve(IntPtr window, uint flags);
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string file);
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern void SHChangeNotify(int change, uint flags, string item, IntPtr other);

    internal static string Program(string shortcut)
    {
        object shell = new ShellLink();
        try
        {
            ((System.Runtime.InteropServices.ComTypes.IPersistFile)shell).Load(shortcut, 0);
            StringBuilder program = new StringBuilder(1024);
            ((IShellLink)shell).GetPath(program, program.Capacity, IntPtr.Zero, 0);
            return program.ToString();
        }
        finally { Marshal.FinalReleaseComObject(shell); }
    }

    internal static void Save(string shortcut, string program, string folder)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(shortcut));
        object shell = new ShellLink();
        try
        {
            IShellLink link = (IShellLink)shell;
            link.SetPath(program);
            link.SetWorkingDirectory(folder);
            link.SetIconLocation(program, 0);
            link.SetDescription("Turn a sentence into a 3D world");
            ((System.Runtime.InteropServices.ComTypes.IPersistFile)shell).Save(shortcut, true);
        }
        finally { Marshal.FinalReleaseComObject(shell); }
        // Ask Explorer to draw the icon now: SHCNE_UPDATEITEM, SHCNF_PATHW.
        SHChangeNotify(0x00002000, 0x0005, shortcut, IntPtr.Zero);
    }
}
