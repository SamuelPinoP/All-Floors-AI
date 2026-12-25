using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

// The studio's Update button: downloads the newest setup file, checks it and hands over
// to it. Setup closes the studio, updates it and opens it again.
internal sealed class UpdateWindow : StudioDialog
{
    private readonly string folder;
    private readonly CancellationTokenSource stopping = new CancellationTokenSource();

    internal UpdateWindow(string folder) : base("Update All Floors AI")
    {
        this.folder = folder;
        StartPosition = FormStartPosition.CenterParent;
        ShowInTaskbar = false;
        Shown += delegate { if (!OnlyPictures) Download(); };
        FormClosing += delegate { stopping.Cancel(); };
    }

    private async void Download()
    {
        PresentWork("Getting the new version", "The studio closes and opens again when it's ready. Your worlds stay as they are.");
        string problem;
        try
        {
            string setup = await Task.Run(delegate { return Updater.Download(Updater.Address, folder, Report, stopping.Token); });
            ProcessStartInfo start = new ProcessStartInfo(setup, "--update --install-dir \"" + folder + "\"");
            start.UseShellExecute = false;
            using (Process.Start(start)) { }
            Close();
            return;
        }
        catch (OperationCanceledException) { problem = "The download took too long. Check your connection and try again."; }
        catch (HttpRequestException) { problem = "The download didn't work. Check your connection and try again."; }
        catch (Exception error) { problem = error.Message; }
        if (stopping.IsCancellationRequested) return;
        PresentProblem(problem);
    }

    private void PresentProblem(string message)
    {
        Present("No update this time", message + " Nothing has changed.", "Try again", delegate { Download(); }, "Close", delegate { Close(); });
    }

    internal static void SavePictures(string folder, string directory)
    {
        using (UpdateWindow window = new UpdateWindow(folder))
        {
            window.PreparePictures();
            window.PresentWork("Getting the new version", "The studio closes and opens again when it's ready. Your worlds stay as they are.");
            window.SavePicture(directory, "update-downloading");
            window.PresentProblem("The download didn't work. Check your connection and try again.");
            window.SavePicture(directory, "update-problem");
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) stopping.Dispose();
        base.Dispose(disposing);
    }
}

internal static class Updater
{
    internal const string Address = "https://github.com/SamuelPinoP/All-Floors-AI/releases/latest/download/";
    private const string SetupName = "All-Floors-AI-Setup.exe";

    private static string Downloads(string folder) { return Path.Combine(folder, ".runtime", "updates"); }

    // The address is fixed here. Nothing the page or the release says can change where this looks.
    internal static string Download(string address, string folder, Action<double> report, CancellationToken stop)
    {
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        Directory.CreateDirectory(Downloads(folder));
        string setup = Path.Combine(Downloads(folder), SetupName);
        using (HttpClient client = new HttpClient())
        {
            client.Timeout = TimeSpan.FromMinutes(30);
            client.DefaultRequestHeaders.UserAgent.ParseAdd("All-Floors-AI");
            string sum = client.GetAsync(address + SetupName + ".sha256", stop).GetAwaiter().GetResult().EnsureSuccessStatusCode().Content.ReadAsStringAsync().GetAwaiter().GetResult();
            Match expected = Regex.Match(sum, "^([0-9a-f]{64})  " + Regex.Escape(SetupName) + "\\s*$");
            if (!expected.Success) throw new InvalidDataException("The new version has no checksum, so it wasn't used.");
            using (HttpResponseMessage response = client.GetAsync(address + SetupName, HttpCompletionOption.ResponseHeadersRead, stop).GetAwaiter().GetResult())
            using (Stream from = response.EnsureSuccessStatusCode().Content.ReadAsStreamAsync().GetAwaiter().GetResult())
            using (FileStream to = File.Create(setup))
            {
                long total = response.Content.Headers.ContentLength ?? 0, done = 0;
                byte[] buffer = new byte[81920];
                int read;
                while ((read = from.Read(buffer, 0, buffer.Length)) > 0)
                {
                    stop.ThrowIfCancellationRequested();
                    to.Write(buffer, 0, read);
                    done += read;
                    if (report != null && total > 0) report((double)done / total);
                }
            }
            using (FileStream file = File.OpenRead(setup))
            using (SHA256 hash = SHA256.Create())
                if (BitConverter.ToString(hash.ComputeHash(file)).Replace("-", "").ToLowerInvariant() != expected.Groups[1].Value)
                {
                    file.Close();
                    File.Delete(setup);
                    throw new InvalidDataException("The downloaded file was damaged, so it wasn't used.");
                }
        }
        string installed = FileVersionInfo.GetVersionInfo(Path.Combine(folder, InstallTarget.Launcher)).ProductVersion;
        if (!IsNewer(FileVersionInfo.GetVersionInfo(setup).ProductVersion, installed))
            throw new InvalidOperationException("You already have the newest version, " + installed + ".");
        return setup;
    }

    // 0.6.0 is newer than 0.6.0-preview.2, which is newer than 0.6.0-preview.1 and 0.5.9.
    internal static bool IsNewer(string offered, string installed)
    {
        Match one = Regex.Match(offered ?? "", "^(\\d+\\.\\d+\\.\\d+)(?:-.*?(\\d*))?$");
        Match other = Regex.Match(installed ?? "", "^(\\d+\\.\\d+\\.\\d+)(?:-.*?(\\d*))?$");
        if (!one.Success || !other.Success) return false;
        int order = new Version(one.Groups[1].Value).CompareTo(new Version(other.Groups[1].Value));
        return order != 0 ? order > 0 : Preview(one) > Preview(other);
    }

    private static int Preview(Match version)
    {
        int number;
        if (!version.Groups[2].Success) return Int32.MaxValue; // A finished version comes after its previews.
        return Int32.TryParse(version.Groups[2].Value, out number) ? number : 0;
    }

    internal static void RemoveDownloads(string folder)
    {
        try { if (Directory.Exists(Downloads(folder))) Directory.Delete(Downloads(folder), true); }
        catch (IOException) { } // The setup file that just opened this studio is still closing.
        catch (UnauthorizedAccessException) { }
    }

    // For the test on CI: the same download and checks against files served by the test itself.
    internal static string Check(string address, string folder)
    {
        if (!new Uri(address).IsLoopback) throw new ArgumentException("The update check only reads from this PC.");
        try { Download(address, folder, null, CancellationToken.None); return "ready"; }
        catch (Exception error) { return error.Message; }
    }
}
