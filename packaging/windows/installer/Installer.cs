using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;
using System.Runtime.InteropServices;

[assembly: AssemblyTitle("All Floors AI Setup")]
[assembly: AssemblyProduct("All Floors AI")]
[assembly: AssemblyDescription("Install and open the All Floors AI studio")]

internal static class Installer
{
    private static void Install(string destination, string desktop, bool launch)
    {
        string parent = Path.GetDirectoryName(destination);
        if (String.IsNullOrEmpty(parent)) throw new ArgumentException("Choose an installation folder.");
        Directory.CreateDirectory(parent);
        Assembly assembly = Assembly.GetExecutingAssembly();
        string launcher = Path.Combine(destination, "All Floors AI.exe");
        if (Directory.Exists(destination))
        {
            // Keep the existing studio, projects and model. Add the launcher if needed.
            if (!File.Exists(Path.Combine(destination, "start.bat")) ||
                !File.Exists(Path.Combine(destination, "python", "python.exe")))
                throw new IOException("The installation folder already exists and is not an All Floors AI installation.");
            if (!File.Exists(launcher))
            {
                using (Stream source = assembly.GetManifestResourceStream("AllFloorsLauncher.exe"))
                using (FileStream target = new FileStream(launcher, FileMode.CreateNew, FileAccess.Write))
                    source.CopyTo(target);
            }
        }
        else
        {
            string staging = Path.Combine(parent, ".all-floors-install-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(staging);
            using (Stream source = assembly.GetManifestResourceStream("AllFloorsPayload.zip"))
            using (ZipArchive archive = new ZipArchive(source, ZipArchiveMode.Read))
                archive.ExtractToDirectory(staging);
            Directory.Move(Path.Combine(staging, "All-Floors-AI"), destination);
            Directory.Delete(staging);
        }
        Directory.CreateDirectory(desktop);
        string shortcutPath = Path.Combine(desktop, "All Floors AI.lnk");
        object shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        object shortcut = null;
        try
        {
            dynamic automation = shell;
            shortcut = automation.CreateShortcut(shortcutPath);
            dynamic link = shortcut;
            if (File.Exists(shortcutPath) && !String.Equals((string)link.TargetPath, launcher, StringComparison.OrdinalIgnoreCase))
                throw new IOException("A different All Floors AI desktop shortcut already exists.");
            link.TargetPath = launcher;
            link.WorkingDirectory = destination;
            link.IconLocation = launcher + ",0";
            link.Save();
        }
        finally
        {
            if (shortcut != null) Marshal.FinalReleaseComObject(shortcut);
            if (shell != null) Marshal.FinalReleaseComObject(shell);
        }
        if (launch) Process.Start(new ProcessStartInfo(launcher) { UseShellExecute = true, WorkingDirectory = destination });
    }

    [STAThread]
    private static int Main(string[] args)
    {
        string destination = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Programs", "All Floors AI");
        string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        bool launch = true;
        Form progress = null;
        try
        {
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--install-dir" && i + 1 < args.Length) destination = Path.GetFullPath(args[++i]);
                else if (args[i] == "--desktop-dir" && i + 1 < args.Length) desktop = Path.GetFullPath(args[++i]);
                else if (args[i] == "--no-launch") launch = false;
                else throw new ArgumentException("Unknown installer option.");
            }
            if (args.Length == 0)
            {
                Application.EnableVisualStyles();
                progress = new Form();
                progress.Text = "All Floors AI";
                progress.Icon = System.Drawing.Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location);
                progress.Width = 360;
                progress.Height = 110;
                progress.StartPosition = FormStartPosition.CenterScreen;
                progress.FormBorderStyle = FormBorderStyle.FixedDialog;
                progress.ControlBox = false;
                progress.Controls.Add(new Label { Text = "Installing All Floors AI...", Dock = DockStyle.Fill,
                    TextAlign = System.Drawing.ContentAlignment.MiddleCenter });
                progress.Show();
                Application.DoEvents();
            }
            Install(destination, desktop, launch);
            return 0;
        }
        catch (Exception error)
        {
            if (args.Length == 0) MessageBox.Show(error.Message, "All Floors AI installer", MessageBoxButtons.OK, MessageBoxIcon.Error);
            else Console.Error.WriteLine(error.Message);
            return 1;
        }
        finally { if (progress != null) progress.Dispose(); }
    }
}
