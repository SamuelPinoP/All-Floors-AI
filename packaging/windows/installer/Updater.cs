using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;

// Gets the newest setup file, checks it and hands over to it. Setup closes the studio, updates it and opens it again.
internal static class Updater
{
    internal const string Releases = "https://github.com/SamuelPinoP/All-Floors-AI/releases/latest";
    internal const string Address = Releases + "/download/";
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
            // What an earlier start got, or what a setup that failed left, needn't come again.
            if (!File.Exists(setup) || SumOf(setup) != expected.Groups[1].Value)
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
            if (SumOf(setup) != expected.Groups[1].Value)
            {
                File.Delete(setup);
                throw new InvalidDataException("The downloaded file was damaged, so it wasn't used.");
            }
        }
        string installed = FileVersionInfo.GetVersionInfo(Path.Combine(folder, InstallTarget.Launcher)).ProductVersion;
        if (!IsNewer(FileVersionInfo.GetVersionInfo(setup).ProductVersion, installed))
            throw new InvalidOperationException("You already have the newest version, " + installed + ".");
        return setup;
    }

    private static string SumOf(string file)
    {
        using (FileStream content = File.OpenRead(file))
        using (SHA256 hash = SHA256.Create())
            return BitConverter.ToString(hash.ComputeHash(content)).Replace("-", "").ToLowerInvariant();
    }

    private static string Mark(string folder) { return Path.Combine(folder, ".runtime", "update-tried.txt"); }

    // Starts the setup file. The mark tells the next start of the studio what was tried.
    internal static void HandOver(string setup, string folder, string version)
    {
        ProcessStartInfo start = new ProcessStartInfo(setup, "--update --install-dir \"" + folder + "\"");
        start.UseShellExecute = false;
        File.WriteAllText(Mark(folder), version);
        try { using (Process.Start(start)) { } }
        catch { TakeMark(folder); throw; }
    }

    // The version that was handed to setup since the last start, or null.
    internal static string TakeMark(string folder)
    {
        try
        {
            if (!File.Exists(Mark(folder))) return null;
            string version = File.ReadAllText(Mark(folder)).Trim();
            File.Delete(Mark(folder));
            return Regex.IsMatch(version, "^\\d+\\.\\d+\\.\\d+(-[0-9A-Za-z.-]+)?$") ? version : null;
        }
        catch (IOException) { return null; }
        catch (UnauthorizedAccessException) { return null; }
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

    // For the test on CI: the same question, download and checks, against what the test itself serves.
    internal static string Check(string address, string folder)
    {
        if (!new Uri(address).IsLoopback) throw new ArgumentException("The update check only reads from this PC.");
        try
        {
            if (address.EndsWith("/latest", StringComparison.Ordinal)) return SelfUpdate.Newest(address, CancellationToken.None);
            Download(address, folder, null, CancellationToken.None);
            return "ready";
        }
        catch (Exception error) { return error.Message; }
    }
}
