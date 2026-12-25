using System;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("All Floors AI")]
[assembly: AssemblyProduct("All Floors AI")]
[assembly: AssemblyDescription("All Floors AI desktop studio")]

internal static class Launcher
{
    [STAThread]
    private static int Main(string[] args)
    {
        int port = 0;
        string result = null;
        string screenshot = null;
        string pictures = null;
        string uninstall = null;
        string updates = null;
        bool quiet = false;
        string folder = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
        try
        {
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--check-desktop") continue;
                if (args[i] == "--port" && i + 1 < args.Length) port = Int32.Parse(args[++i]);
                else if (args[i] == "--result" && i + 1 < args.Length) result = Path.GetFullPath(args[++i]);
                else if (args[i] == "--screenshot" && i + 1 < args.Length) screenshot = Path.GetFullPath(args[++i]);
                else if (args[i] == "--uninstall")
                    uninstall = i + 1 < args.Length && !args[i + 1].StartsWith("--", StringComparison.Ordinal) ? Path.GetFullPath(args[++i]) : folder;
                else if (args[i] == "--quiet") quiet = true;
                else if (args[i] == "--pictures" && i + 1 < args.Length) pictures = Path.GetFullPath(args[++i]);
                else if (args[i] == "--check-update" && i + 1 < args.Length) updates = args[++i];
                else throw new ArgumentException("Unknown launcher option.");
            }
            if (port != 0 && (port < 1024 || port > 65535)) throw new ArgumentException("Invalid port.");
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            if (uninstall != null) return UninstallWindow.Start(uninstall, quiet, pictures);
            if (pictures != null) { UpdateWindow.SavePictures(folder, pictures); return 0; }
            if (updates != null) { File.WriteAllText(result, Updater.Check(updates, folder)); return 0; }
            string instance = "Local\\AllFloorsAIStudio";
            if (result != null) instance += "Check" + Guid.NewGuid().ToString("N");
            bool created;
            using (Mutex mutex = new Mutex(true, instance, out created))
            using (EventWaitHandle activate = new EventWaitHandle(false, EventResetMode.AutoReset, instance + "Activate"))
            {
                if (!created)
                {
                    activate.Set();
                    return 0;
                }
                Updater.RemoveDownloads(folder);
                if (result == null)
                {
                    string marker = Path.Combine(folder, ".runtime", "webview2-notice-shown");
                    if (!File.Exists(marker))
                    {
                        string notice = Path.Combine(folder, "licenses", "webview2", "WebView2-notice.txt");
                        MessageBox.Show(File.ReadAllText(notice), "All Floors AI · Third-party notices",
                            MessageBoxButtons.OK, MessageBoxIcon.Information);
                        Directory.CreateDirectory(Path.GetDirectoryName(marker));
                        File.WriteAllText(marker, "shown");
                    }
                }
                using (StudioWindow window = new StudioWindow(folder, port, result, screenshot, activate))
                    Application.Run(window);
                return result == null || (File.Exists(result) && File.ReadAllText(result) == "ok") ? 0 : 1;
            }
        }
        catch (Exception error)
        {
            if (result != null) File.WriteAllText(result, error.Message);
            else MessageBox.Show(error.Message, "All Floors AI", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
