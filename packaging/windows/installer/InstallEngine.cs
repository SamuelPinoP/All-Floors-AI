using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

internal sealed class InstallStopped : Exception { }

// Where the studio goes: its folder and the folders that get an icon.
internal sealed class InstallTarget
{
    internal const string Name = "All Floors AI";
    internal const string Launcher = Name + ".exe";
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

    internal Process Launch()
    {
        ProcessStartInfo start = new ProcessStartInfo(Path.Combine(Folder, Launcher));
        start.UseShellExecute = true;
        start.WorkingDirectory = Folder;
        return Process.Start(start);
    }
}

// Unpacks the new version next to the old one, then swaps them. Until the swap nothing
// in the installed folder changes, and a swap that fails puts every file back.
internal sealed class InstallEngine
{
    private const string StagingPrefix = ".all-floors-install-";
    // Everything setup has ever installed. Worlds (backend\data), the local model and
    // settings (.runtime) are not here, so no installation touches them.
    private static readonly string[] Owned = {
        "python", "backend\\app", "frontend\\dist", "licenses", "LICENSE", "README.txt", "start.bat", "start.ps1",
        "Create Start Menu Shortcut.ps1", "Install All Floors AI.bat", "Install All Floors AI.ps1", InstallTarget.Launcher,
        "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll"
    };
    private readonly InstallTarget target;
    private volatile bool stopped;
    private bool keepStaging;

    internal InstallEngine(InstallTarget target) { this.target = target; }

    // Takes effect while unpacking; the swap that follows always finishes.
    internal void Stop() { stopped = true; }

    internal void Run(Action<double> report)
    {
        string parent = Path.GetDirectoryName(target.Folder);
        if (String.IsNullOrEmpty(parent)) throw new ArgumentException("Choose a folder for the studio.");
        Directory.CreateDirectory(parent);
        string staging = Path.Combine(parent, StagingPrefix + Guid.NewGuid().ToString("N").Substring(0, 8));
        Directory.CreateDirectory(staging);
        try
        {
            string package = Path.Combine(staging, "new");
            Unpack(package, report);
            if (stopped) throw new InstallStopped();
            Swap(package, Path.Combine(staging, "old"));
            if (report != null) report(1);
        }
        finally { if (!keepStaging) TryDelete(staging); }
        // What an installation that lost power left behind.
        foreach (string left in Directory.GetDirectories(parent, StagingPrefix + "*")) TryDelete(left);
    }

    private void Unpack(string package, Action<double> report)
    {
        using (Stream source = Assembly.GetExecutingAssembly().GetManifestResourceStream("AllFloorsPayload.zip"))
        using (ZipArchive archive = new ZipArchive(source, ZipArchiveMode.Read))
        {
            const string root = "All-Floors-AI/";
            long total = 0, done = 0;
            foreach (ZipArchiveEntry entry in archive.Entries) total += entry.Length;
            CheckSpace(package, total);
            byte[] buffer = new byte[81920];
            foreach (ZipArchiveEntry entry in archive.Entries)
            {
                string name = entry.FullName.Replace('\\', '/');
                if (!name.StartsWith(root, StringComparison.Ordinal) || name.EndsWith("/", StringComparison.Ordinal)) continue;
                string file = Path.GetFullPath(Path.Combine(package, name.Substring(root.Length)));
                if (!file.StartsWith(package + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("The installer is damaged. Download it again.");
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                using (Stream from = entry.Open())
                using (FileStream to = File.Create(file))
                {
                    int read;
                    while ((read = from.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        if (stopped) throw new InstallStopped();
                        to.Write(buffer, 0, read);
                        done += read;
                        if (report != null) report(0.95 * done / total);
                    }
                }
            }
        }
    }

    private static void CheckSpace(string folder, long needed)
    {
        long free;
        try { free = new DriveInfo(Path.GetPathRoot(folder)).AvailableFreeSpace; }
        catch (ArgumentException) { return; } // A network folder has no drive to ask.
        needed += 100L << 20;
        if (free < needed)
            throw new IOException("The studio needs " + (needed >> 20) + " MB, and this drive has " + (free >> 20) + " MB free.");
    }

    private void Swap(string package, string old)
    {
        List<string> items = new List<string>(Owned);
        foreach (string item in PackagedItems(package))
            if (!items.Exists(delegate(string known) { return String.Equals(known, item, StringComparison.OrdinalIgnoreCase); }))
                items.Add(item);
        List<Action> undo = new List<Action>();
        try
        {
            foreach (string item in items)
            {
                string installed = Path.Combine(target.Folder, item);
                string saved = Path.Combine(old, item);
                string fresh = Path.Combine(package, item);
                if (Exists(installed))
                {
                    Move(installed, saved);
                    undo.Add(delegate { Move(saved, installed); });
                }
                if (Exists(fresh))
                {
                    Move(fresh, installed);
                    undo.Add(delegate { Move(installed, fresh); });
                }
            }
        }
        catch (Exception error)
        {
            undo.Reverse();
            keepStaging = true; // Until everything is back, the old files are only in there.
            foreach (Action step in undo) step();
            keepStaging = false;
            if (error is IOException || error is UnauthorizedAccessException)
                throw new IOException("Another program is using the studio's files. Close it and try again.", error);
            throw;
        }
    }

    // The files and folders at the top of the package. backend and frontend are opened
    // one level further, because the worlds live beside backend\app.
    private static IEnumerable<string> PackagedItems(string package)
    {
        foreach (string path in Directory.GetFileSystemEntries(package))
        {
            string name = Path.GetFileName(path);
            if (name != "backend" && name != "frontend") { yield return name; continue; }
            foreach (string child in Directory.GetFileSystemEntries(path)) yield return Path.Combine(name, Path.GetFileName(child));
        }
    }

    private static bool Exists(string path) { return File.Exists(path) || Directory.Exists(path); }

    private static void Move(string from, string to)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(to));
        for (int attempt = 0; ; attempt++)
        {
            try
            {
                if (Directory.Exists(from)) Directory.Move(from, to);
                else File.Move(from, to);
                return;
            }
            // A virus scanner holds new files for a moment.
            catch (IOException) { if (attempt == 9) throw; }
            catch (UnauthorizedAccessException) { if (attempt == 9) throw; }
            Thread.Sleep(300);
        }
    }

    private static void TryDelete(string folder)
    {
        for (int attempt = 0; attempt < 5; attempt++)
        {
            try { if (Directory.Exists(folder)) Directory.Delete(folder, true); return; }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            Thread.Sleep(200);
        }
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
