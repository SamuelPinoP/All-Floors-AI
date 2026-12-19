using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("All Floors AI")]
[assembly: AssemblyProduct("All Floors AI")]
[assembly: AssemblyDescription("Open the All Floors AI studio")]

internal static class Launcher
{
    [STAThread]
    private static int Main(string[] args)
    {
        try
        {
            string folder = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            string arguments = "";
            bool hidden = false;
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--no-browser") { arguments += " -NoBrowser"; hidden = true; }
                else if (args[i] == "--port" && i + 1 < args.Length)
                {
                    int port = Int32.Parse(args[++i]);
                    if (port < 1024 || port > 65535) throw new ArgumentException("Invalid port.");
                    arguments += " -Port " + port;
                }
                else throw new ArgumentException("Unknown launcher option.");
            }
            ProcessStartInfo start = new ProcessStartInfo(Path.Combine(folder, "start.bat"), arguments.Trim());
            start.WorkingDirectory = folder;
            start.UseShellExecute = true;
            if (hidden) start.WindowStyle = ProcessWindowStyle.Hidden;
            using (Process process = Process.Start(start))
            {
                if (process == null) throw new InvalidOperationException("Could not start the studio.");
                process.WaitForExit();
                return process.ExitCode;
            }
        }
        catch (Exception error)
        {
            if (args.Length == 0) MessageBox.Show(error.Message, "All Floors AI", MessageBoxButtons.OK, MessageBoxIcon.Error);
            else Console.Error.WriteLine(error.Message);
            return 1;
        }
    }
}
