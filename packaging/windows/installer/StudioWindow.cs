using System;
using System.Diagnostics;
using System.Drawing;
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
    private readonly Label loading = new Label();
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
        Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location);
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1440, 900);
        WindowState = FormWindowState.Maximized;
        MinimumSize = new Size(900, 600);
        BackColor = Color.FromArgb(17, 38, 53);
        MenuStrip menu = new MenuStrip();
        ToolStripMenuItem help = new ToolStripMenuItem("Help");
        ToolStripMenuItem notices = new ToolStripMenuItem("Third-party notices");
        notices.Click += delegate { ShowNotices(); };
        help.DropDownItems.Add(notices);
        menu.Items.Add(help);
        MainMenuStrip = menu;
        Controls.Add(menu);
        view.Dock = DockStyle.Fill;
        view.Visible = false;
        Controls.Add(view);
        view.BringToFront();
        loading.Dock = DockStyle.Fill;
        loading.TextAlign = ContentAlignment.MiddleCenter;
        loading.Font = new Font("Segoe UI", 16);
        loading.ForeColor = Color.White;
        loading.Text = "Starting All Floors AI...";
        Controls.Add(loading);
        loading.BringToFront();
        menu.BringToFront();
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
            if (port == 0) port = AvailablePort();
            StartBackend();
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
            string profile = Path.Combine(folder, ".runtime", "webview2");
            CoreWebView2EnvironmentOptions options = new CoreWebView2EnvironmentOptions();
            options.IsCustomCrashReportingEnabled = true;
            CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null, profile, options);
            await view.EnsureCoreWebView2Async(environment);
            if (stopping.IsCancellationRequested) return;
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
                string rendered = await view.ExecuteScriptAsync(
                    "!!(document.querySelector('canvas') && document.querySelector('textarea'))");
                if (rendered == "true")
                {
                    loading.Visible = false;
                    view.Visible = true;
                    view.BringToFront();
                    MainMenuStrip.BringToFront();
                    if (result != null)
                    {
                        if (screenshot != null)
                        {
                            await Task.Delay(1200, stopping.Token);
                            using (FileStream image = File.Create(screenshot))
                                await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, image);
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
