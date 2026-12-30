using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

// Looks for a newer version each time the studio opens, gets it and hands over to its setup file (#546).
// The studio starts beside all of this, so nothing here can keep it from opening.
internal sealed class SelfUpdate : IDisposable
{
    internal const string Looking = "looking", Current = "current", Unreachable = "unreachable", Found = "found",
        Getting = "getting", Ready = "ready", Failed = "failed", Updated = "updated";

    private readonly string folder;
    private readonly CancellationTokenSource stopping = new CancellationTokenSource();
    private string setup;
    private bool busy;

    internal readonly string Installed;
    internal string State = Looking, Version = "", Why = "";
    internal double Share;

    // Called on a thread of its own as well.
    internal event Action Changed;

    internal SelfUpdate(string folder)
    {
        this.folder = folder;
        Installed = FileVersionInfo.GetVersionInfo(Path.Combine(folder, InstallTarget.Launcher)).ProductVersion;
    }

    private string OffMark { get { return Path.Combine(folder, ".runtime", "updates-off"); } }

    // Whether a new version comes by itself. It does unless somebody switched it off, here or for the whole PC with
    // P2W_UPDATES=off, as the test of the setup file does: it is about the version it tests.
    internal bool Automatic
    {
        get { return !File.Exists(OffMark) && Environment.GetEnvironmentVariable("P2W_UPDATES") != "off"; }
        set
        {
            Directory.CreateDirectory(Path.GetDirectoryName(OffMark));
            if (value) File.Delete(OffMark);
            else File.WriteAllText(OffMark, "");
            Tell(State);
        }
    }

    // What the last start handed to setup, and whether that worked. After a failure this start doesn't try again,
    // because setup may just have opened the studio itself. The next one does.
    internal bool LastTime()
    {
        string tried = Updater.TakeMark(folder);
        if (tried == null) return true;
        Version = tried;
        if (tried == Installed)
        {
            Updater.RemoveDownloads(folder);
            State = Updated;
            return true;
        }
        Why = "The update to " + tried + " didn't finish. You still have " + Installed + ", and your worlds are as they were.";
        State = Failed;
        return false;
    }

    // Asks for the newest version, and gets it when it may. `asked` is somebody's own press.
    internal async Task Look(bool asked)
    {
        if (busy) return;
        busy = true;
        bool wasUpdated = State == Updated;
        try
        {
            if (!wasUpdated) Tell(Looking);
            string newest = await Task.Run(delegate { return Newest(Updater.Releases, stopping.Token); });
            if (!Updater.IsNewer(newest, Installed)) { if (!wasUpdated) Tell(Current); return; }
            Version = newest;
            Why = !Automatic ? "" : CostsMoney() ? "Your connection may cost money for each megabyte, so it waits for you." : "";
            if (!asked && (!Automatic || Why.Length > 0)) { Tell(Found); return; }
            Share = 0;
            Tell(Getting);
            setup = await Task.Run(delegate { return Updater.Download(Updater.Address, folder, Report, stopping.Token); });
            Tell(Ready);
        }
        catch (Exception error)
        {
            if (stopping.IsCancellationRequested) return;
            bool web = error is HttpRequestException || error is OperationCanceledException;
            if (State == Looking || wasUpdated && State == Updated) { if (!wasUpdated) Tell(Unreachable); return; }
            Why = (web ? "The download didn't work. Check your connection." : error.Message) + " Nothing has changed.";
            Tell(Failed);
        }
        finally { busy = false; }
    }

    private int told = -1;
    private void Report(double share)
    {
        Share = share;
        int percent = (int)(share * 100);
        if (percent == told) return;
        told = percent;
        Tell(Getting);
    }

    private void Tell(string state)
    {
        State = state;
        Action changed = Changed;
        if (changed != null) changed();
    }

    // The setup file wouldn't start.
    internal void GaveUp(string why)
    {
        Why = why + " Nothing has changed.";
        Tell(Failed);
    }

    // Starts the setup file that is there. It closes the studio, updates it and opens it again.
    internal void HandOver() { Updater.HandOver(setup, folder, Version); }

    // The address of the newest release ends with its version. Asking for it needs no account and has no limit an hour.
    internal static string Newest(string address, CancellationToken stop)
    {
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        using (HttpClientHandler handler = new HttpClientHandler())
        {
            handler.AllowAutoRedirect = false;
            using (HttpClient client = new HttpClient(handler))
            {
                client.Timeout = TimeSpan.FromSeconds(6);
                client.DefaultRequestHeaders.UserAgent.ParseAdd("All-Floors-AI");
                using (HttpResponseMessage response = client.GetAsync(address, HttpCompletionOption.ResponseHeadersRead, stop).GetAwaiter().GetResult())
                {
                    Uri to = response.Headers.Location;
                    Match version = Regex.Match(to == null ? "" : to.OriginalString, "/releases/tag/v(\\d+\\.\\d+\\.\\d+)$");
                    if (!version.Success) throw new HttpRequestException("No version was named.");
                    return version.Groups[1].Value;
                }
            }
        }
    }

    // For the page: Settings and the top bar show it.
    internal string Json()
    {
        return "{\"kind\":\"update\",\"state\":" + Quoted(State) + ",\"version\":" + Quoted(Version) + ",\"installed\":" + Quoted(Installed) +
            ",\"share\":" + Share.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture) +
            ",\"why\":" + Quoted(Why) + ",\"automatic\":" + (Automatic ? "true" : "false") + "}";
    }

    internal static string Quoted(string text)
    {
        StringBuilder quoted = new StringBuilder("\"");
        foreach (char letter in text ?? "")
            if (letter == '"' || letter == '\\') quoted.Append('\\').Append(letter);
            else if (letter < ' ' || letter > '~') quoted.Append("\\u").Append(((int)letter).ToString("x4"));
            else quoted.Append(letter);
        return quoted.Append('"').ToString();
    }

    [ComImport, Guid("DCB00008-570F-4A9B-8D69-199FDBA5723B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface INetworkCostManager { void GetCost(out uint cost, IntPtr destination); }

    // A phone's connection, or one with a limit. Windows knows.
    private static bool CostsMoney()
    {
        try
        {
            Type manager = Type.GetTypeFromCLSID(new Guid("DCB00C01-570F-4A9B-8D69-199FDBA5723B"));
            uint cost;
            ((INetworkCostManager)Activator.CreateInstance(manager)).GetCost(out cost, IntPtr.Zero);
            return (cost & 0x50006) != 0; // Limited, by the megabyte, over the limit, or abroad.
        }
        catch (Exception error)
        {
            if (error is COMException || error is InvalidCastException || error is ArgumentNullException) return false;
            throw;
        }
    }

    public void Dispose()
    {
        if (stopping.IsCancellationRequested) return; // The window is disposed of when it closes, and once more after that.
        stopping.Cancel();
        stopping.Dispose();
    }
}
