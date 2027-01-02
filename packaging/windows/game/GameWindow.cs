// The window of a game that was exported as a Windows app. It shows the folder "game" beside it, and nothing else.
// The studio puts this program into the game under the game's own name (backend/app/engines/game_export.py).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("A game made with All Floors AI")]
[assembly: AssemblyProduct("A game made with All Floors AI")]
[assembly: AssemblyDescription("A game made with All Floors AI")]

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        string result = null;
        string picture = null;
        for (int i = 0; i + 1 < args.Length; i++)
        {
            if (args[i] == "--check") result = Path.GetFullPath(args[++i]);
            else if (args[i] == "--picture") picture = Path.GetFullPath(args[++i]);
        }
        // The libraries lie inside this program, so that a player sees one file to double-click.
        // Each is loaded once: two copies of one library don't know each other's types.
        Dictionary<string, Assembly> loaded = new Dictionary<string, Assembly>();
        AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs wanted)
        {
            string name = new AssemblyName(wanted.Name).Name + ".dll";
            Assembly known;
            if (loaded.TryGetValue(name, out known)) return known;
            using (Stream library = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            {
                if (library == null) return null;
                byte[] content = new byte[library.Length];
                int read = 0;
                while (read < content.Length)
                {
                    int more = library.Read(content, read, content.Length - read);
                    if (more == 0) return null;
                    read += more;
                }
                return loaded[name] = Assembly.Load(content);
            }
        };
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        try
        {
            Play(result, picture);
            return result == null || (File.Exists(result) && File.ReadAllText(result) == "ok") ? 0 : 1;
        }
        catch (Exception error)
        {
            if (result != null) File.WriteAllText(result, error.ToString());
            else MessageBox.Show(error.Message, "The game can't start", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    // On its own, because the libraries have to be found before this is read.
    [MethodImpl(MethodImplOptions.NoInlining)]
    private static void Play(string result, string picture)
    {
        using (GameWindow window = new GameWindow(result, picture)) Application.Run(window);
    }
}

internal sealed class GameWindow : Form
{
    // Never looked up on the network: WebView2 answers it from the folder.
    private const string Host = "game.all-floors.example";
    private readonly string home = Path.Combine(Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location), "game");
    private readonly string result;
    private readonly string picture;
    private readonly WebView2 view = new WebView2();
    private FormWindowState before = FormWindowState.Maximized;
    private bool full;

    internal GameWindow(string result, string picture)
    {
        this.result = result;
        this.picture = picture;
        string[] about = File.ReadAllLines(Path.Combine(home, "windows", "game.txt"));
        if (about.Length < 2 || !Regex.IsMatch(about[0], "^[A-Za-z0-9_-]{1,80}$")) throw new InvalidDataException("The file game.txt is damaged. Unzip the game again.");
        Text = about[1];
        Tag = about[0];
        BackColor = Color.FromArgb(14, 15, 17);
        ClientSize = new Size(1280, 720);
        MinimumSize = new Size(640, 400);
        StartPosition = FormStartPosition.CenterScreen;
        WindowState = FormWindowState.Maximized;
        Icon = Look();
        view.Dock = DockStyle.Fill;
        view.DefaultBackgroundColor = BackColor;
        view.KeyDown += Key;
        Controls.Add(view);
        Shown += Open;
    }

    /// <summary>The picture of the world, as the small one in the taskbar.</summary>
    private Icon Look()
    {
        try
        {
            using (Image world = Image.FromFile(Path.Combine(home, "picture.jpg")))
            using (Bitmap small = new Bitmap(64, 64))
            using (Graphics graphics = Graphics.FromImage(small))
            {
                if (world.Width < 64 || world.Height < 64) throw new InvalidDataException();
                int side = Math.Min(world.Width, world.Height);
                graphics.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                graphics.DrawImage(world, new Rectangle(0, 0, 64, 64), (world.Width - side) / 2, (world.Height - side) / 2, side, side, GraphicsUnit.Pixel);
                return Icon.FromHandle(small.GetHicon());
            }
        }
        catch (Exception)
        {
            return Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location);
        }
    }

    private async void Open(object sender, EventArgs e)
    {
        try
        {
            CoreWebView2Environment.SetLoaderDllFolderPath(Path.Combine(home, "windows"));
            // Saved games stay when the folder of the game is moved or replaced by a newer one.
            string saves = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "All Floors Games", (string)Tag);
            // A laptop often has two graphics cards, and Windows gives a page the slow one.
            CoreWebView2EnvironmentOptions options = new CoreWebView2EnvironmentOptions("--force_high_performance_gpu" + (result == null ? "" : " --enable-unsafe-swiftshader"));
            CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null, saves, options);
            await view.EnsureCoreWebView2Async(environment);
            CoreWebView2 page = view.CoreWebView2;
            CoreWebView2Settings settings = page.Settings;
            settings.AreDevToolsEnabled = false;
            settings.AreDefaultContextMenusEnabled = false;
            settings.AreBrowserAcceleratorKeysEnabled = false;
            settings.IsStatusBarEnabled = false;
            settings.IsZoomControlEnabled = false;
            settings.IsGeneralAutofillEnabled = false;
            settings.IsPasswordAutosaveEnabled = false;
            settings.IsSwipeNavigationEnabled = false;
            page.SetVirtualHostNameToFolderMapping(Host, home, CoreWebView2HostResourceAccessKind.DenyCors);
            page.PermissionRequested += delegate(object source, CoreWebView2PermissionRequestedEventArgs asked) { asked.State = CoreWebView2PermissionState.Deny; };
            // A game has no way out of its folder.
            page.NewWindowRequested += delegate(object source, CoreWebView2NewWindowRequestedEventArgs link) { link.Handled = true; };
            page.NavigationStarting += delegate(object source, CoreWebView2NavigationStartingEventArgs going)
            {
                Uri to;
                if (!Uri.TryCreate(going.Uri, UriKind.Absolute, out to) || to.Host != Host) going.Cancel = true;
            };
            page.ContainsFullScreenElementChanged += delegate { Fill(page.ContainsFullScreenElement); };
            page.WindowCloseRequested += delegate { Close(); };
            page.ProcessFailed += delegate(object source, CoreWebView2ProcessFailedEventArgs failed)
            {
                if (failed.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited) page.Reload();
            };
            if (result != null) view.NavigationCompleted += Check;
            view.Source = new Uri("https://" + Host + "/index.html");
        }
        catch (WebView2RuntimeNotFoundException)
        {
            if (result != null) { Finish("WebView2 is missing"); return; }
            if (MessageBox.Show(this, "This game needs Microsoft Edge WebView2, which Windows 11 has already. Do you want to play in your web browser instead?",
                Text, MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes)
                using (Process.Start(new ProcessStartInfo(Path.Combine(home, "index.html")) { UseShellExecute = true })) { }
            Close();
        }
        catch (Exception error)
        {
            if (result != null) { Finish(error.ToString()); return; }
            MessageBox.Show(this, error.Message, "The game can't start", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    private void Key(object sender, KeyEventArgs e)
    {
        if (e.KeyCode != Keys.F11 && !(e.Alt && e.KeyCode == Keys.Enter)) return;
        e.Handled = true;
        Fill(!full);
    }

    private void Fill(bool fill)
    {
        if (fill == full) return;
        full = fill;
        if (fill)
        {
            before = WindowState;
            // A maximized window only covers the taskbar when it becomes maximized without a border.
            WindowState = FormWindowState.Normal;
            FormBorderStyle = FormBorderStyle.None;
            WindowState = FormWindowState.Maximized;
        }
        else
        {
            FormBorderStyle = FormBorderStyle.Sizable;
            WindowState = before;
        }
        view.Focus();
    }

    /// <summary>For the automatic check: waits until the title screen of the game stands over its world.</summary>
    private async void Check(object sender, CoreWebView2NavigationCompletedEventArgs e)
    {
        try
        {
            if (!e.IsSuccess) throw new InvalidOperationException("The page could not be opened: " + e.WebErrorStatus);
            for (int i = 0; i < 900; i++)
            {
                if (await view.ExecuteScriptAsync("!!document.querySelector('.game--title')") == "true")
                {
                    await Task.Delay(1500);
                    using (MemoryStream drawn = new MemoryStream())
                    {
                        await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, drawn);
                        if (picture != null) File.WriteAllBytes(picture, drawn.ToArray());
                        drawn.Position = 0;
                        int colours = Colours(drawn);
                        Finish(colours > 200 ? "ok" : "The window is nearly empty: " + colours + " colours.");
                    }
                    return;
                }
                await Task.Delay(100);
            }
            Finish("The title screen didn't appear. The page says: " + await view.ExecuteScriptAsync("document.body.innerText.slice(0, 400)"));
        }
        catch (Exception error) { Finish(error.ToString()); }
    }

    /// <summary>How many different colours a picture has. A world has hundreds, an empty window a few.</summary>
    private static int Colours(Stream drawn)
    {
        Dictionary<int, bool> seen = new Dictionary<int, bool>();
        using (Bitmap picture = new Bitmap(drawn))
            for (int y = 0; y < picture.Height; y += 8)
                for (int x = 0; x < picture.Width; x += 8) seen[picture.GetPixel(x, y).ToArgb()] = true;
        return seen.Count;
    }

    private void Finish(string outcome)
    {
        File.WriteAllText(result, outcome);
        Close();
    }
}
