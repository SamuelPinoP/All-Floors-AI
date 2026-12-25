using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;

internal sealed class InstallStopped : Exception { }

// Unpacks the new version next to the old one, then swaps them. Until the swap nothing
// in the installed folder changes, and a swap that fails puts every file back.
internal sealed class InstallEngine
{
    private const string StagingPrefix = ".all-floors-install-";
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
        List<string> items = new List<string>(InstallTarget.Owned);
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
