using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;

// Windows' "Uninstall" button opens this. It keeps the worlds unless the person says otherwise, twice.
internal sealed class UninstallWindow : StudioDialog
{
    private readonly InstallTarget target;
    private readonly bool hasWorlds;
    private bool working;

    private UninstallWindow(InstallTarget target) : base("Uninstall All Floors AI")
    {
        this.target = target;
        hasWorlds = target.HasWorlds;
        Shown += delegate { if (!OnlyPictures) Ask(); };
        FormClosing += delegate(object sender, FormClosingEventArgs e) { e.Cancel = working; };
    }

    // The studio can't delete the file it runs from, so a copy in the temporary folder does the work.
    internal static int Start(string folder, bool quiet, string pictures)
    {
        InstallTarget target = InstallTarget.ForCurrentUser();
        target.Folder = folder;
        if (pictures != null)
        {
            using (UninstallWindow window = new UninstallWindow(target)) window.SavePictures(pictures);
            return 0;
        }
        string self = Assembly.GetExecutingAssembly().Location;
        string home = Path.Combine(Path.GetTempPath(), "All Floors AI uninstall");
        if (!String.Equals(Path.GetDirectoryName(self), home, StringComparison.OrdinalIgnoreCase))
        {
            if (!InstallTarget.IsStudio(folder)) throw new InvalidOperationException("The studio isn't installed in this folder.");
            Directory.CreateDirectory(home);
            string copy = Path.Combine(home, InstallTarget.Launcher);
            File.Copy(self, copy, true);
            ProcessStartInfo start = new ProcessStartInfo(copy, "--uninstall \"" + folder + "\"" + (quiet ? " --quiet" : ""));
            start.UseShellExecute = false;
            start.WorkingDirectory = home;
            using (Process.Start(start)) { }
            return 0;
        }
        if (quiet) { Uninstaller.Remove(target, false, null); return 0; }
        using (UninstallWindow window = new UninstallWindow(target)) Application.Run(window);
        return 0;
    }

    private void Ask()
    {
        if (!hasWorlds)
        {
            Present("Remove All Floors AI?", "This removes the studio and local AI from this PC. You have no saved worlds here.",
                "Remove", delegate { Remove(false); }, "Cancel", delegate { Close(); });
            return;
        }
        Present("Remove All Floors AI?", "This removes the studio and local AI from this PC. Your saved worlds can stay, ready for the next time you install.",
            "Remove, keep my worlds", delegate { Remove(false); }, "Remove everything", delegate { AskAgain(); });
    }

    private void AskAgain()
    {
        Present("Delete your worlds too?", "Every world saved on this PC would be gone for good. This can't be undone.",
            "Keep my worlds", delegate { Remove(false); }, "Delete my worlds", delegate { Remove(true); });
    }

    private async void Remove(bool worlds)
    {
        working = true;
        PresentWork("Removing All Floors AI", worlds ? "The studio, local AI and your worlds." : "Your worlds stay in " + target.Worlds);
        Exception problem = null;
        try { await Task.Run(delegate { Uninstaller.Remove(target, worlds, Report); }); }
        catch (Exception error) { problem = error; }
        working = false;
        if (problem != null)
            Present("Something is still in use", problem.Message, "Try again", delegate { Remove(worlds); }, "Close", delegate { Close(); });
        else
            Present("All Floors AI is removed", target.HasWorlds ? "Your worlds are in " + target.Worlds : "Nothing is left on this PC.",
                "Close", delegate { Close(); }, null, null);
    }

    private void SavePictures(string directory)
    {
        PreparePictures();
        Ask();
        SavePicture(directory, "uninstall");
        AskAgain();
        SavePicture(directory, "uninstall-worlds");
    }
}

internal static class Uninstaller
{
    internal static void Remove(InstallTarget target, bool worlds, Action<double> report)
    {
        if (!InstallTarget.IsStudio(target.Folder)) throw new InvalidOperationException("The studio isn't installed in this folder.");
        RunningStudio.Close(target.Folder);
        string[] items = new string[InstallTarget.Owned.Length + 2];
        InstallTarget.Owned.CopyTo(items, 0);
        items[items.Length - 2] = ".runtime";
        items[items.Length - 1] = worlds ? "backend\\data" : null;
        // Only what setup and the studio made is deleted, never the folder as a whole:
        // the person may keep files of their own in it.
        for (int i = 0; i < items.Length; i++)
        {
            if (items[i] != null) Delete(Path.Combine(target.Folder, items[i]));
            if (report != null) report((i + 1.0) / items.Length);
        }
        foreach (string folder in new string[] { "backend", "frontend", "" })
        {
            string path = Path.Combine(target.Folder, folder);
            if (Directory.Exists(path) && Directory.GetFileSystemEntries(path).Length == 0) Directory.Delete(path);
        }
        target.RemoveShortcuts();
        target.Unregister();
    }

    private static void Delete(string path)
    {
        for (int attempt = 0; ; attempt++)
        {
            try
            {
                if (File.Exists(path)) { File.SetAttributes(path, FileAttributes.Normal); File.Delete(path); }
                else if (Directory.Exists(path)) Directory.Delete(path, true);
                return;
            }
            catch (IOException) { if (attempt == 19) throw; }
            catch (UnauthorizedAccessException) { if (attempt == 19) throw; }
            System.Threading.Thread.Sleep(250);
        }
    }
}
