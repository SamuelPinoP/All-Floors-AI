using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class StudioWindow : Form
{
    private readonly string folder;
    private readonly string result;
    private readonly string screenshot;
    private readonly WebView2 view = new WebView2();
    private readonly StudioLoadingScreen loading = new StudioLoadingScreen();
    private readonly WindowButtons buttons;
    private readonly SelfUpdate update;
    private readonly System.Windows.Forms.Timer activationTimer = new System.Windows.Forms.Timer();
    private readonly CancellationTokenSource stopping = new CancellationTokenSource();
    private readonly object logLock = new object();
    private readonly TaskCompletionSource<bool> listening = new TaskCompletionSource<bool>();
    private readonly Stopwatch clock = Stopwatch.StartNew();
    private Process backend;
    private bool closing;
    private bool allowClose;
    private bool checkedPage;
    private bool opensWorld;
    // The studio is there to be seen, and somebody wants to work while the new version comes.
    private bool studioReady, meanwhile;
    // How large the window was before it went to the taskbar.
    private FormWindowState before = FormWindowState.Maximized;
    private int port;

    internal StudioWindow(string folder, int requestedPort, string result, string screenshot, EventWaitHandle activate)
    {
        this.folder = folder;
        this.result = result;
        this.screenshot = screenshot;
        port = requestedPort;
        Text = "All Floors AI";
        FormBorderStyle = FormBorderStyle.None;
        Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location);
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1440, 900);
        WindowState = FormWindowState.Maximized;
        MinimumSize = new Size(900, 600);
        BackColor = StudioLook.Graphite;
        view.Dock = DockStyle.Fill;
        // White unless it's told otherwise, which flashed whenever the page had nothing to show yet.
        view.DefaultBackgroundColor = BackColor;
        Controls.Add(view);
        view.BringToFront();
        Controls.Add(loading);
        loading.BringToFront();
        buttons = new WindowButtons(this);
        Controls.Add(buttons);
        buttons.BringToFront();
        update = new SelfUpdate(folder);
        update.Changed += delegate { if (IsHandleCreated && !closing) BeginInvoke((Action)ShowUpdate); };
        Resize += delegate
        {
            Padding = WindowState == FormWindowState.Maximized ? Padding.Empty : new Padding(5);
            if (WindowState != FormWindowState.Minimized) before = WindowState;
        };
        Padding = WindowState == FormWindowState.Maximized ? Padding.Empty : new Padding(5);
        activationTimer.Interval = 300;
        activationTimer.Tick += delegate
        {
            if (activate.WaitOne(0))
            {
                if (WindowState == FormWindowState.Minimized) WindowState = before;
                Activate();
            }
        };
        Shown += StartStudio;
        FormClosing += CloseStudio;
    }

    private void ShowNotices()
    {
        string path = Path.Combine(folder, "licenses", "webview2", "WebView2-notice.txt");
        MessageBox.Show(this, File.ReadAllText(path), "All Floors AI · Third-party notices",
            MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    // A version that comes while the studio still starts goes first: setup opens the new one by itself.
    private void ShowUpdate()
    {
        if (closing) return;
        bool first = loading.Visible && !meanwhile;
        if (first && update.State == SelfUpdate.Getting)
            loading.SetUpdate("Version " + update.Version + " is out. Getting it: " + (int)(update.Share * 100) + "%", update.Share,
                "The studio opens with it by itself. Your worlds stay as they are.", "Open the studio meanwhile", delegate { meanwhile = true; ShowStudio(); });
        else if (first && update.State == SelfUpdate.Ready)
        {
            loading.SetUpdate("Updating to version " + update.Version, 1, "This window closes, and the new studio opens by itself.", "", null);
            StartSetup();
        }
        else ShowStudio();
        if (studioReady) view.CoreWebView2.PostWebMessageAsJson(update.Json());
    }

    // The start screen goes once the studio is there, unless a new version is about to take its place.
    private void ShowStudio()
    {
        if (!loading.Visible || !meanwhile && (update.State == SelfUpdate.Getting || update.State == SelfUpdate.Ready)) return;
        loading.EndUpdate();
        if (!studioReady) return;
        loading.Visible = false;
        view.Focus();
    }

    private void StartSetup()
    {
        try { update.HandOver(); }
        catch (Exception error)
        {
            Log("The setup file could not start: " + error.Message);
            update.GaveUp(error.Message);
            return;
        }
        Close();
    }

    private async void LookForUpdate()
    {
        // After an update that failed, this start only says so. Setup may have opened the studio itself just now.
        if (!update.LastTime()) { ShowUpdate(); return; }
        await update.Look(false);
        Log("Newest version: " + update.State + " " + update.Version);
    }

    // What the studio's page asks of its window. Only the studio's own page is listened to.
    private async void Heard(string message)
    {
        Match bar = Regex.Match(message ?? "", "^bar:(\\d{1,4})$");
        if (bar.Success)
        {
            // How high the page's own top bar is. The answer is how much of it the window's buttons need.
            buttons.SetBar(Int32.Parse(bar.Groups[1].Value));
            view.CoreWebView2.PostWebMessageAsJson("{\"kind\":\"buttons\",\"width\":" + buttons.Width + "}");
        }
        else if (message == "update") view.CoreWebView2.PostWebMessageAsJson(update.Json());
        else if (message == "update:get") { meanwhile = true; await update.Look(true); }
        else if (message == "update:look") await update.Look(false);
        else if (message == "update:restart" && update.State == SelfUpdate.Ready) StartSetup();
        else if (message == "update:on") { update.Automatic = true; if (update.State == SelfUpdate.Found) await update.Look(false); }
        else if (message == "update:off") update.Automatic = false;
        else if (message == "notices") ShowNotices();
    }

    private static int AvailablePort()
    {
        TcpListener listener = new TcpListener(IPAddress.Loopback, 0);
        try
        {
            listener.Start();
            return ((IPEndPoint)listener.LocalEndpoint).Port;
        }
        finally { listener.Stop(); }
    }

    private void Log(string line)
    {
        if (line == null) return;
        try
        {
            lock (logLock)
            {
                string directory = Path.Combine(folder, ".runtime", "logs");
                Directory.CreateDirectory(directory);
                File.AppendAllText(Path.Combine(directory, "studio-desktop.log"), line + Environment.NewLine);
            }
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    private void StartBackend()
    {
        // Closing stdin asks Uvicorn to exit through its normal application lifespan.
        string script = "import sys,threading,uvicorn;sys.path.insert(0,'backend');" +
            "s=uvicorn.Server(uvicorn.Config('app.main:app',host='127.0.0.1',port=" + port + ",log_level='info'));" +
            "threading.Thread(target=lambda: (sys.stdin.read(),setattr(s,'should_exit',True)),daemon=True).start();s.run()";
        ProcessStartInfo start = new ProcessStartInfo(Path.Combine(folder, "python", "python.exe"), "-c \"" + script + "\"");
        start.WorkingDirectory = folder;
        start.UseShellExecute = false;
        start.CreateNoWindow = true;
        start.RedirectStandardInput = true;
        start.RedirectStandardOutput = true;
        start.RedirectStandardError = true;
        start.EnvironmentVariables["PYTHONUNBUFFERED"] = "1";
        backend = new Process();
        backend.StartInfo = start;
        backend.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e) { Log(e.Data); };
        backend.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e)
        {
            Log(e.Data);
            if (e.Data != null && e.Data.Contains("Uvicorn running on")) listening.TrySetResult(true);
        };
        backend.Start();
        backend.BeginOutputReadLine();
        backend.BeginErrorReadLine();
    }

    private async Task PrepareView(string profile, CoreWebView2EnvironmentOptions options)
    {
        CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null, profile, options);
        await view.EnsureCoreWebView2Async(environment);
        // The page's top bar moves the window, and two presses on it make it larger or smaller.
        try { view.CoreWebView2.Settings.IsNonClientRegionSupportEnabled = true; }
        catch (NotImplementedException) { Log("This WebView2 is too old for the page's bar to move the window."); }
        Log("Window ready after " + clock.ElapsedMilliseconds + " ms");
    }

    private async void StartStudio(object sender, EventArgs e)
    {
        activationTimer.Start();
        try
        {
            if (port == 0) port = AvailablePort();
            StartBackend();
            if (result == null) LookForUpdate();
            loading.SetStage(0.15f, "Starting the studio");
            // The page's window takes about as long to start as the service, so they start together.
            string profile = Path.Combine(folder, ".runtime", "webview2");
            // The very first start shows the finished sample world. Later ones open the home screen.
            opensWorld = result != null || !Directory.Exists(profile);
            // A laptop often has two graphics cards, and Windows gives a page the slow one. Speed says which one draws.
            CoreWebView2EnvironmentOptions options = new CoreWebView2EnvironmentOptions("--force_high_performance_gpu");
            options.IsCustomCrashReportingEnabled = true;
            Task prepared = PrepareView(profile, options);
            string address = "http://127.0.0.1:" + port, first = "/";
            // The service says when it listens. Asking earlier costs two seconds a time, because
            // Windows keeps trying a port that nothing answers on.
            for (int i = 0; i < 600 && !listening.Task.IsCompleted && !backend.HasExited && !stopping.IsCancellationRequested; i++)
                await Task.WhenAny(listening.Task, Task.Delay(100));
            using (HttpClient client = new HttpClient(new HttpClientHandler { UseProxy = false }))
            {
                client.Timeout = TimeSpan.FromSeconds(2);
                bool ready = false;
                for (int i = 0; i < 1200 && !stopping.IsCancellationRequested; i++)
                {
                    if (backend.HasExited) throw new InvalidOperationException("The studio service exited. See the local desktop log.");
                    try
                    {
                        using (HttpResponseMessage response = await client.GetAsync(address + "/api/health", stopping.Token))
                            ready = response.IsSuccessStatusCode;
                    }
                    catch (HttpRequestException) { }
                    catch (TaskCanceledException) { }
                    if (ready) break;
                    await Task.Delay(50, stopping.Token);
                }
                if (!ready) throw new TimeoutException("The studio service did not start in time.");
                if (opensWorld)
                {
                    Match world = Regex.Match(await client.GetStringAsync(address + "/api/projects"), "\"id\":\\s*\"(p_\\w+)\"");
                    if (world.Success) first = "/#/world/" + world.Groups[1].Value;
                    else opensWorld = false;
                }
            }
            Log("Service ready after " + clock.ElapsedMilliseconds + " ms");
            loading.SetStage(0.6f, "Opening your worlds");
            await prepared;
            if (stopping.IsCancellationRequested) return;
            loading.SetStage(0.8f, "Opening your worlds");
            view.CoreWebView2.WebMessageReceived += delegate(object page, CoreWebView2WebMessageReceivedEventArgs message)
            {
                if (!message.Source.StartsWith(address + "/", StringComparison.Ordinal)) return;
                string words = message.TryGetWebMessageAsString();
                BeginInvoke((Action)delegate { if (!closing) Heard(words); });
            };
            // Links to other sites open in the person's browser.
            view.CoreWebView2.NewWindowRequested += delegate(object page, CoreWebView2NewWindowRequestedEventArgs link)
            {
                link.Handled = true;
                if (link.Uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                    using (Process.Start(new ProcessStartInfo(link.Uri) { UseShellExecute = true })) { }
            };
            // The log says when the part that draws stops, and why. Without the page's own part nothing is left to show.
            view.CoreWebView2.ProcessFailed += delegate(object page, CoreWebView2ProcessFailedEventArgs failed)
            {
                Log("Browser part stopped: " + failed.ProcessFailedKind + ", " + failed.Reason);
                if (failed.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) view.CoreWebView2.Reload();
            };
            view.NavigationCompleted += PageLoaded;
            view.Source = new Uri(address + first);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            if (!stopping.IsCancellationRequested)
                Fail("Microsoft Edge WebView2 Runtime is required to open the studio. Install the Evergreen Runtime from Microsoft and try again.");
        }
        catch (Exception error) { if (!stopping.IsCancellationRequested) Fail(error.Message); }
    }

    private async void PageLoaded(object sender, CoreWebView2NavigationCompletedEventArgs e)
    {
        if (checkedPage) return;
        try
        {
            if (!e.IsSuccess) throw new InvalidOperationException("The studio page could not be opened.");
            checkedPage = true;
            Log("Page ready after " + clock.ElapsedMilliseconds + " ms");
            // The start screen covers the page until the home screen or, on the first start, the first
            // world is drawn. A PC that needs over ten seconds for that sees the studio around it meanwhile.
            for (int i = 0; i < 1200 && !stopping.IsCancellationRequested; i++)
            {
                string rendered = await view.ExecuteScriptAsync(opensWorld && i < 200
                    ? "!!document.querySelector('.viewport[data-drawn=true]')"
                    : "!!document.querySelector('main textarea')");
                if (rendered == "true")
                {
                    Log("Studio ready after " + clock.ElapsedMilliseconds + " ms");
                    studioReady = true;
                    ShowStudio();
                    if (result != null)
                    {
                        buttons.Check();
                        // The page knows where the window's buttons are, and leaves them room.
                        // It tells the window how high its bar is, so right after another screen came up the two need a moment to agree.
                        string room = "";
                        for (int tries = 0; tries < 20 && room != "\"ok\""; tries++)
                        {
                            if (tries > 0) await Task.Delay(250, stopping.Token);
                            room = await view.ExecuteScriptAsync("(() => { const bar = document.querySelector('.topbar');" +
                                "return Math.round(parseFloat(getComputedStyle(bar).paddingRight) * devicePixelRatio) >= " + buttons.Width +
                                " && Math.abs(bar.getBoundingClientRect().height * devicePixelRatio - " + buttons.Height + ") < 2 ? 'ok'" +
                                ": getComputedStyle(bar).paddingRight + ' ' + bar.getBoundingClientRect().height + ' at ' + devicePixelRatio })()");
                        }
                        if (room != "\"ok\"") throw new InvalidOperationException("The window's buttons (" + buttons.Size + ") cover the studio's bar: " + room);
                        if (screenshot != null)
                        {
                            await Task.Delay(1200, stopping.Token);
                            using (MemoryStream image = new MemoryStream())
                            {
                                await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, image);
                                image.Position = 0;
                                using (Bitmap page = new Bitmap(image))
                                using (Bitmap desktop = new Bitmap(page.Width, page.Height))
                                using (Graphics graphics = Graphics.FromImage(desktop))
                                using (Bitmap corner = new Bitmap(buttons.Width, buttons.Height))
                                {
                                    buttons.DrawToBitmap(corner, new Rectangle(Point.Empty, corner.Size));
                                    graphics.DrawImage(page, new Rectangle(Point.Empty, page.Size));
                                    graphics.DrawImage(corner, new Rectangle(new Point(buttons.Left - view.Left, 0), corner.Size));
                                    desktop.Save(screenshot, ImageFormat.Png);
                                }
                            }
                        }
                        File.WriteAllText(result, "ok");
                        Close();
                    }
                    return;
                }
                await Task.Delay(50, stopping.Token);
            }
            throw new TimeoutException("The studio interface did not render.");
        }
        catch (Exception error) { if (!stopping.IsCancellationRequested) Fail(error.Message); }
    }

    private void Fail(string message)
    {
        Log(message);
        if (result != null) { File.WriteAllText(result, message); Close(); return; }
        MessageBox.Show(this, message, "All Floors AI could not start", MessageBoxButtons.OK, MessageBoxIcon.Error);
        Close();
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WindowLimits { internal Point Reserved, MaxSize, MaxPosition, MinTrack, MaxTrack; }

    [StructLayout(LayoutKind.Sequential)]
    private struct Sides { internal int Left, Top, Right, Bottom; }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern int SetWindowLong(IntPtr window, int index, int value);
    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);

    // Windows gives a window without a frame no snapping, no layouts, no shadow and no menu. So it gets the frame
    // back, and WndProc keeps the whole of it for the page. Windows Forms isn't told: it would add the frame to
    // each size it works out, and the window would grow whenever it comes back from the taskbar.
    private void FrameForWindows()
    {
        const int style = -16, frame = 0x000F0000; // Sizing, minimize, maximize and the menu.
        int now = GetWindowLong(Handle, style);
        if ((now & frame) == frame) return;
        SetWindowLong(Handle, style, now | frame);
        SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, 0x0037); // Only the frame changed.
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        FrameForWindows();
    }

    protected override void OnStyleChanged(EventArgs e)
    {
        base.OnStyleChanged(e);
        if (IsHandleCreated) FrameForWindows();
    }

    protected override void WndProc(ref Message message)
    {
        const int minMaxInfo = 0x0024, dpiChanged = 0x02E0, roomInside = 0x0083, frameActive = 0x0086;
        if (message.Msg == roomInside) { message.Result = IntPtr.Zero; return; } // All of the window is the page's.
        if (message.Msg == frameActive) message.LParam = new IntPtr(-1); // Without drawing the frame again.
        if (message.Msg == minMaxInfo)
        {
            // Maximized, the window fills the screen it is on and leaves the taskbar visible.
            base.WndProc(ref message);
            Screen screen = Screen.FromHandle(Handle);
            WindowLimits limits = (WindowLimits)Marshal.PtrToStructure(message.LParam, typeof(WindowLimits));
            limits.MaxPosition = new Point(screen.WorkingArea.X - screen.Bounds.X, screen.WorkingArea.Y - screen.Bounds.Y);
            limits.MaxSize = new Point(screen.WorkingArea.Width, screen.WorkingArea.Height);
            Marshal.StructureToPtr(limits, message.LParam, false);
            return;
        }
        if (message.Msg == dpiChanged)
        {
            // The window moved to a screen with another scale: keep its text sharp and its size alike.
            float scale = (message.WParam.ToInt64() & 0xFFFF) / 96f;
            buttons.SetScale(scale);
            loading.SetScale(scale);
            Sides to = (Sides)Marshal.PtrToStructure(message.LParam, typeof(Sides));
            if (WindowState == FormWindowState.Normal) SetBounds(to.Left, to.Top, to.Right - to.Left, to.Bottom - to.Top);
            return;
        }
        const int hitTest = 0x0084;
        if (message.Msg == hitTest && WindowState == FormWindowState.Normal)
        {
            Point point = PointToClient(Cursor.Position);
            bool left = point.X < 6, right = point.X >= ClientSize.Width - 6;
            bool top = point.Y < 6, bottom = point.Y >= ClientSize.Height - 6;
            int hit = top && left ? 13 : top && right ? 14 : bottom && left ? 16 : bottom && right ? 17
                : left ? 10 : right ? 11 : top ? 12 : bottom ? 15 : 0;
            if (hit != 0) { message.Result = new IntPtr(hit); return; }
        }
        base.WndProc(ref message);
    }

    private async void CloseStudio(object sender, FormClosingEventArgs e)
    {
        if (allowClose) return;
        e.Cancel = true;
        if (closing) return;
        closing = true;
        stopping.Cancel();
        activationTimer.Stop();
        if (backend != null)
        {
            Process owned = backend;
            await Task.Run(delegate
            {
                try
                {
                    if (!owned.HasExited)
                    {
                        owned.StandardInput.Close();
                        if (!owned.WaitForExit(20000)) { owned.Kill(); owned.WaitForExit(5000); }
                    }
                }
                catch (InvalidOperationException) { }
                catch (IOException) { }
            });
            owned.Dispose();
            backend = null;
        }
        allowClose = true;
        Close();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) { activationTimer.Dispose(); update.Dispose(); stopping.Dispose(); }
        base.Dispose(disposing);
    }
}
