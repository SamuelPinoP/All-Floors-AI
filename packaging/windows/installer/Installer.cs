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
    internal static void Prepare(string destination)
    {
        string parent = Path.GetDirectoryName(destination);
        if (String.IsNullOrEmpty(parent)) throw new ArgumentException("Choose an installation folder.");
        Directory.CreateDirectory(parent);
        Assembly assembly = Assembly.GetExecutingAssembly();
        if (Directory.Exists(destination))
        {
            // Keep the existing studio, projects and model. Add the launcher if needed.
            if (!File.Exists(Path.Combine(destination, "start.bat")) ||
                !File.Exists(Path.Combine(destination, "python", "python.exe")))
                throw new IOException("The installation folder already exists and is not an All Floors AI installation.");
            string staging = Path.Combine(parent, ".all-floors-install-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(staging);
            try
            {
                using (Stream source = assembly.GetManifestResourceStream("AllFloorsPayload.zip"))
                using (ZipArchive archive = new ZipArchive(source, ZipArchiveMode.Read))
                    archive.ExtractToDirectory(staging);
                string package = Path.Combine(staging, "All-Floors-AI");
                foreach (string name in new string[] { "All Floors AI.exe", "Microsoft.Web.WebView2.Core.dll",
                    "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll", "start.bat", "start.ps1", "LICENSE" })
                    File.Copy(Path.Combine(package, name), Path.Combine(destination, name), true);
                foreach (string name in new string[] { "python", "backend/app", "frontend/dist", "licenses" })
                {
                    string source = Path.Combine(package, name);
                    foreach (string file in Directory.GetFiles(source, "*", SearchOption.AllDirectories))
                    {
                        string target = Path.Combine(destination, name, file.Substring(source.Length + 1));
                        Directory.CreateDirectory(Path.GetDirectoryName(target));
                        File.Copy(file, target, true);
                    }
                }
            }
            finally { Directory.Delete(staging, true); }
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
    }

    internal static void CreateDesktopShortcut(string destination, string desktop)
    {
        string launcher = Path.Combine(destination, "All Floors AI.exe");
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
    }

    internal static void Launch(string destination)
    {
        string launcher = Path.Combine(destination, "All Floors AI.exe");
        using (Process process = Process.Start(new ProcessStartInfo(launcher) { UseShellExecute = true, WorkingDirectory = destination })) { }
    }

    [STAThread]
    private static int Main(string[] args)
    {
        string destination = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Programs", "All Floors AI");
        string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        bool launch = true;
        try
        {
            if (args.Length == 0 || (args.Length == 1 && args[0] == "--check-wizard"))
            {
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                using (SetupWizard wizard = new SetupWizard(destination, desktop, args.Length != 0))
                {
                    Application.Run(wizard);
                    return args.Length == 0 || wizard.CheckPassed ? 0 : 1;
                }
            }
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--install-dir" && i + 1 < args.Length) destination = Path.GetFullPath(args[++i]);
                else if (args[i] == "--desktop-dir" && i + 1 < args.Length) desktop = Path.GetFullPath(args[++i]);
                else if (args[i] == "--no-launch") launch = false;
                else throw new ArgumentException("Unknown installer option.");
            }
            Prepare(destination);
            CreateDesktopShortcut(destination, desktop);
            if (launch) Launch(destination);
            return 0;
        }
        catch (Exception error)
        {
            if (args.Length == 0) MessageBox.Show(error.Message, "All Floors AI installer", MessageBoxButtons.OK, MessageBoxIcon.Error);
            else Console.Error.WriteLine(error.Message);
            return 1;
        }
    }
}
