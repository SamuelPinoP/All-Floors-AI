using System;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("All Floors AI Setup")]
[assembly: AssemblyProduct("All Floors AI")]
[assembly: AssemblyDescription("Install and open the All Floors AI studio")]

// Opened with a double-click, setup installs straight away and opens the studio.
// With options it works without a window, for updates and the tests on CI.
internal static class Installer
{
    [STAThread]
    private static int Main(string[] args)
    {
        InstallTarget target = InstallTarget.ForCurrentUser();
        string pictures = null;
        bool launch = true;
        bool closeRunning = false;
        bool register = true;
        bool window = args.Length == 0;
        bool update = false;
        try
        {
            for (int i = 0; i < args.Length; i++)
            {
                bool hasValue = i + 1 < args.Length;
                if (args[i] == "--install-dir" && hasValue) target.Folder = InstallTarget.Resolve(args[++i]);
                else if (args[i] == "--desktop-dir" && hasValue) target.Desktop = Path.GetFullPath(args[++i]);
                else if (args[i] == "--start-menu-dir" && hasValue) target.StartMenu = Path.GetFullPath(args[++i]);
                else if (args[i] == "--pictures" && hasValue) pictures = Path.GetFullPath(args[++i]);
                else if (args[i] == "--no-launch") launch = false;
                else if (args[i] == "--no-register") register = false;
                else if (args[i] == "--close-running") closeRunning = true;
                else if (args[i] == "--update") window = update = true; // The studio's own Update button.
                else throw new ArgumentException("Unknown setup option: " + args[i]);
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            if (pictures != null) { SetupWindow.SavePictures(target, pictures); return 0; }

            bool first;
            using (Mutex single = new Mutex(true, "Local\\AllFloorsAISetup", out first))
            {
                if (!first) throw new InvalidOperationException("Setup is already open.");
                if (window)
                {
                    using (SetupWindow setup = new SetupWindow(target, update))
                    {
                        Application.Run(setup);
                        return setup.Installed ? 0 : 1;
                    }
                }
                if (RunningStudio.IsOpen(target.Folder))
                {
                    if (!closeRunning) throw new IOException("All Floors AI is open. Close it first.");
                    RunningStudio.Close(target.Folder);
                }
                new InstallEngine(target).Run(null);
                Exception shortcuts = target.CreateShortcuts();
                if (register) target.Register();
                if (shortcuts != null) throw shortcuts;
                if (launch) using (target.Launch()) { }
                return 0;
            }
        }
        catch (Exception error)
        {
            if (window) MessageBox.Show(error.Message, "All Floors AI Setup", MessageBoxButtons.OK, MessageBoxIcon.Error);
            else Console.Error.WriteLine(error.Message);
            return 1;
        }
    }
}
