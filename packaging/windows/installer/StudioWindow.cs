using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Reflection;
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
    private readonly EventWaitHandle activate;
    private readonly WebView2 view = new WebView2();
    private readonly StudioLoadingScreen loading = new StudioLoadingScreen();
    private readonly StudioTitleBar titleBar;
    private readonly System.Windows.Forms.Timer activationTimer = new System.Windows.Forms.Timer();
    private readonly CancellationTokenSource stopping = new CancellationTokenSource();
    private readonly object logLock = new object();
    private Process backend;
    private bool closing;
    private bool allowClose;
    private bool checkedPage;
    private int port;

    internal StudioWindow(string folder, int requestedPort, string result, string screenshot, EventWaitHandle activate)
    {
        this.folder = folder;
        this.result = result;
        this.screenshot = screenshot;
        this.activate = activate;
        port = requestedPort;
        Text = "All Floors AI";
        FormBorderStyle = FormBorderStyle.None;
        Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location);
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1440, 900);
        WindowState = FormWindowState.Maximized;
        MinimumSize = new Size(900, 600);
        BackColor = Color.FromArgb(25, 38, 58);
        MaximizedBounds = Screen.FromPoint(Cursor.Position).WorkingArea;
        view.Dock = DockStyle.Fill;
        view.Visible = false;
        Controls.Add(view);
        view.BringToFront();
        Controls.Add(loading);
        loading.BringToFront();
        titleBar = new StudioTitleBar(this, ShowNotices, ShowModelSetup);
        Controls.Add(titleBar);
        titleBar.BringToFront();
        Resize += delegate
        {
            Padding = WindowState == FormWindowState.Maximized ? Padding.Empty : new Padding(5);
            titleBar.BringToFront();
        };
        Padding = WindowState == FormWindowState.Maximized ? Padding.Empty : new Padding(5);
        activationTimer.Interval = 300;
        activationTimer.Tick += delegate
        {
            if (activate.WaitOne(0))
            {
                if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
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

    private void ShowModelSetup()
    {
        using (LocalModelSetup setup = new LocalModelSetup(folder))
            setup.ShowDialog(this);
    }

    private void ShowUpdate()
    {
        using (UpdateWindow update = new UpdateWindow(folder)) update.ShowDialog(this);
    }

    private void OfferModelSetup()
    {
        string runtime = Path.Combine(folder, ".runtime");
        string marker = Path.Combine(runtime, "local-model-offer-dismissed");
        if (File.Exists(marker) || (File.Exists(Path.Combine(runtime, "llama", "llama-server.exe")) &&
            File.Exists(Path.Combine(runtime, "models", "Qwen3VL-8B-Instruct-Q4_K_M.gguf")))) return;
        using (LocalModelSetup setup = new LocalModelSetup(folder))
        {
            if (setup.ShowDialog(this) != DialogResult.OK)
            {
                Directory.CreateDirectory(runtime);
                File.WriteAllText(marker, "Local AI setup can be opened from Studio help.");
            }
        }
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
        backend.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e) { Log(e.Data); };
        backend.Start();
        backend.BeginOutputReadLine();
        backend.BeginErrorReadLine();
    }

    private async void StartStudio(object sender, EventArgs e)
    {
        activationTimer.Start();
        try
        {
            if (result == null) OfferModelSetup();
            if (port == 0) port = AvailablePort();
            StartBackend();
            loading.SetStage(1, "Starting the local studio service");
            string address = "http://127.0.0.1:" + port;
            using (HttpClient client = new HttpClient())
            {
                client.Timeout = TimeSpan.FromSeconds(2);
                bool ready = false;
                for (int i = 0; i < 180 && !stopping.IsCancellationRequested; i++)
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
                    await Task.Delay(300, stopping.Token);
                }
                if (!ready) throw new TimeoutException("The studio service did not start in time.");
            }
            loading.SetStage(2, "Preparing the desktop renderer");
            string profile = Path.Combine(folder, ".runtime", "webview2");
            CoreWebView2EnvironmentOptions options = new CoreWebView2EnvironmentOptions();
            options.IsCustomCrashReportingEnabled = true;
            CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null, profile, options);
            await view.EnsureCoreWebView2Async(environment);
            if (stopping.IsCancellationRequested) return;
            loading.SetStage(3, "Opening your workspace");
            // The studio's Update button. Only the studio's own page is listened to.
            view.CoreWebView2.WebMessageReceived += delegate(object page, CoreWebView2WebMessageReceivedEventArgs message)
            {
                if (message.Source.StartsWith(address + "/", StringComparison.Ordinal) && message.TryGetWebMessageAsString() == "update")
                    BeginInvoke((Action)ShowUpdate);
            };
            // Links to other sites open in the person's browser.
            view.CoreWebView2.NewWindowRequested += delegate(object page, CoreWebView2NewWindowRequestedEventArgs link)
            {
                link.Handled = true;
                if (link.Uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                    using (Process.Start(new ProcessStartInfo(link.Uri) { UseShellExecute = true })) { }
            };
            view.NavigationCompleted += PageLoaded;
            view.Source = new Uri(address);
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
            for (int i = 0; i < 80 && !stopping.IsCancellationRequested; i++)
            {
                // The home screen has no 3D canvas, so the box to describe a world is the sign that the studio is drawn.
                string rendered = await view.ExecuteScriptAsync("!!document.querySelector('main textarea')");
                if (rendered == "true")
                {
                    loading.SetStage(4, "Workspace ready");
                    loading.Visible = false;
                    view.Visible = true;
                    view.BringToFront();
                    titleBar.BringToFront();
                    view.Focus();
                    if (result != null)
                    {
                        titleBar.CheckWindowControls();
                        if (screenshot != null)
                        {
                            await Task.Delay(1200, stopping.Token);
                            using (MemoryStream image = new MemoryStream())
                            {
                                await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, image);
                                image.Position = 0;
                                using (Bitmap page = new Bitmap(image))
                                using (Bitmap desktop = new Bitmap(page.Width, page.Height + titleBar.Height))
                                using (Graphics graphics = Graphics.FromImage(desktop))
                                using (Bitmap bar = new Bitmap(titleBar.Width, titleBar.Height))
                                {
                                    titleBar.DrawToBitmap(bar, new Rectangle(Point.Empty, bar.Size));
                                    graphics.DrawImageUnscaled(bar, 0, 0);
                                    graphics.DrawImageUnscaled(page, 0, titleBar.Height);
                                    desktop.Save(screenshot, ImageFormat.Png);
                                }
                            }
                        }
                        File.WriteAllText(result, "ok");
                        Close();
                    }
                    return;
                }
                await Task.Delay(250, stopping.Token);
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

    protected override void WndProc(ref Message message)
    {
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
        if (disposing) { activationTimer.Dispose(); stopping.Dispose(); }
        base.Dispose(disposing);
    }
}
