using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

// One window that needs no answer: it installs, makes the icons, opens the studio and goes away.
internal sealed class SetupWindow : Form
{
    private static readonly Color Graphite = Color.FromArgb(24, 25, 27);
    private static readonly Color Edge = Color.FromArgb(58, 60, 64);
    private static readonly Color Bright = Color.FromArgb(244, 242, 238);
    private static readonly Color Quiet = Color.FromArgb(174, 173, 169);
    private static readonly Color Gold = Color.FromArgb(230, 180, 105);

    private readonly InstallTarget target;
    private readonly float scale;
    private readonly Image tower;
    private readonly Font headingFont = new Font("Segoe UI Semibold", 19);
    private readonly Font textFont = new Font("Segoe UI", 10.5f);
    private readonly SetupButton main, second, options, browse, close;
    private readonly TextBox folder = new TextBox();
    private readonly System.Windows.Forms.Timer refresh = new System.Windows.Forms.Timer();
    private InstallEngine engine;
    private Action mainAction, secondAction;
    private string heading = "", detail = "";
    private double progress;
    private float drawn = -1; // The bar's length. Below zero there is no bar.
    private bool choosingFolder, closeWhenStopped, chooseWhenStopped, onlyPictures;
    internal bool Installed { get; private set; }

    [DllImport("user32.dll")]
    private static extern bool ReleaseCapture();
    [DllImport("user32.dll")]
    private static extern IntPtr SendMessage(IntPtr window, int message, IntPtr wParam, IntPtr lParam);
    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    internal SetupWindow(InstallTarget target)
    {
        this.target = target;
        using (Graphics screen = Graphics.FromHwnd(IntPtr.Zero)) scale = screen.DpiX / 96f;
        using (Stream picture = Assembly.GetExecutingAssembly().GetManifestResourceStream("tower.png")) tower = new Bitmap(picture);
        Text = "All Floors AI Setup";
        Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location);
        AutoScaleMode = AutoScaleMode.None;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(Px(600), Px(330));
        BackColor = Graphite;
        ForeColor = Bright;
        Font = textFont;
        DoubleBuffered = true;

        main = AddButton("", true, delegate { mainAction(); });
        second = AddButton("", false, delegate { secondAction(); });
        browse = AddButton("Browse", false, delegate { Browse(); });
        options = AddButton("Options", false, delegate { ChooseFolder(); });
        options.Link = true;
        close = AddButton("×", false, delegate { Close(); });
        close.AccessibleName = "Close setup";
        close.Link = true;
        close.Font = new Font("Segoe UI", 15);
        close.SetBounds(Width - Px(46), Px(6), Px(40), Px(36));
        close.Visible = true;
        options.ForeColor = Quiet;
        options.SetBounds(Px(18), Height - Px(56), Px(84), Px(34));
        folder.AccessibleName = "Installation folder";
        folder.BorderStyle = BorderStyle.FixedSingle;
        folder.BackColor = Color.FromArgb(36, 38, 41);
        folder.ForeColor = Bright;
        folder.Visible = false;
        folder.SetBounds(Px(32), Px(208), Px(410), Px(28));
        Controls.Add(folder);
        browse.SetBounds(Px(454), Px(204), Px(114), Px(34));

        refresh.Interval = 33;
        refresh.Tick += delegate
        {
            if (drawn < 0) return;
            float next = drawn + ((float)progress - drawn) * 0.3f;
            if (Math.Abs(next - drawn) < 0.0005f) return;
            drawn = next;
            Invalidate(new Rectangle(0, Px(214), Width, Px(48)));
        };
        MouseDown += Drag;
        Shown += delegate { Begin(); };
        FormClosing += delegate(object sender, FormClosingEventArgs e)
        {
            // Closing the window stops the installation. The studio that was there stays as it was.
            if (engine == null) return;
            e.Cancel = true;
            closeWhenStopped = true;
            engine.Stop();
        };
    }

    private int Px(float value) { return (int)Math.Round(value * scale); }

    private SetupButton AddButton(string text, bool primary, EventHandler action)
    {
        SetupButton button = new SetupButton(primary ? Gold : Graphite, primary ? Graphite : Bright, primary ? Gold : Edge);
        button.Text = text;
        button.Font = textFont;
        button.Visible = false;
        button.Click += action;
        Controls.Add(button);
        return button;
    }

    // Every state of the window goes through here, so none keeps a button of the one before.
    private void Show(string title, string text, string mainText, Action onMain, string secondText, Action onSecond)
    {
        heading = title;
        detail = text;
        drawn = -1;
        choosingFolder = false;
        folder.Visible = browse.Visible = options.Visible = false;
        mainAction = onMain;
        secondAction = onSecond;
        Place(main, mainText, Px(572));
        Place(second, secondText, mainText == null ? Px(572) : main.Left - Px(10));
        close.Visible = true;
        AcceptButton = mainText == null ? null : main;
        CancelButton = close;
        if (mainText != null) main.Select();
        AccessibleDescription = title + ". " + text;
        Invalidate();
    }

    private void Place(SetupButton button, string text, int right)
    {
        button.Visible = text != null;
        if (text == null) return;
        button.Text = text;
        int width = Math.Max(Px(108), TextRenderer.MeasureText(text, textFont).Width + Px(34));
        button.SetBounds(right - width, Px(272), width, Px(36));
    }

    private void Begin()
    {
        if (onlyPictures) return;
        if (RunningStudio.IsOpen(target.Folder)) ShowRunning();
        else Install(false);
    }

    private void ShowRunning()
    {
        Show("All Floors AI is open", "Setup closes it, updates it and opens it again. Your saved worlds stay as they are.",
            "Close and update", delegate { Install(true); }, "Not now", delegate { Close(); });
    }

    private void ShowInstalling()
    {
        bool update = target.HasStudio;
        Show(update ? "Updating All Floors AI" : "Installing All Floors AI",
            update ? "Your worlds stay as they are. The studio opens when it's ready." : "The studio opens when it's ready. There's nothing else to do.",
            null, null, null, null);
        progress = 0;
        drawn = 0;
        options.Visible = !update;
    }

    private async void Install(bool closeStudio)
    {
        ShowInstalling();
        refresh.Start();
        engine = new InstallEngine(target);
        Exception problem = null;
        Exception shortcuts = null;
        try
        {
            await Task.Run(delegate
            {
                if (closeStudio) RunningStudio.Close(target.Folder);
                engine.Run(delegate(double value) { progress = value; });
                shortcuts = target.CreateShortcuts();
            });
        }
        catch (Exception error) { problem = error; }
        engine = null;
        refresh.Stop();
        if (problem == null) Installed = true;
        if (closeWhenStopped) { Close(); return; }
        if (chooseWhenStopped && problem is InstallStopped) { ShowFolder(); return; }
        chooseWhenStopped = false;
        if (problem != null) { ShowProblem(problem.Message); return; }
        if (shortcuts != null) { ShowNoIcon(); return; }
        await OpenStudio();
    }

    private void ShowProblem(string message)
    {
        Show("Setup couldn't finish", message, "Try again", delegate { Begin(); }, "Close", delegate { Close(); });
    }

    private void ShowNoIcon()
    {
        Show("All Floors AI is installed", "Windows blocked the icon on your desktop or in the Start menu. You can pin the studio to the taskbar while it's open.",
            "Open the studio", async delegate { await OpenStudio(); }, null, null);
    }

    // Setup leaves once the studio's own window is there, so the screen is never empty in between.
    private async Task OpenStudio()
    {
        try
        {
            progress = 1;
            using (Process studio = target.Launch())
                await Task.Run(delegate
                {
                    for (int i = 0; i < 60 && studio != null && !studio.HasExited; i++)
                    {
                        studio.Refresh();
                        if (studio.MainWindowHandle != IntPtr.Zero) return;
                        Thread.Sleep(100);
                    }
                });
            Close();
        }
        catch (Exception error) { ShowProblem("The studio is installed but didn't open. " + error.Message); }
    }

    private void ChooseFolder()
    {
        if (engine == null) { ShowFolder(); return; }
        chooseWhenStopped = true;
        options.Visible = false;
        engine.Stop();
    }

    private void ShowFolder()
    {
        chooseWhenStopped = false;
        Show("Choose a folder", "If you add local AI later, it needs about 10 GB here.",
            "Install", delegate { InstallInFolder(); }, null, null);
        choosingFolder = true;
        folder.Text = target.Folder;
        folder.Visible = browse.Visible = true;
        folder.Select();
    }

    private void InstallInFolder()
    {
        try
        {
            target.Folder = InstallTarget.Resolve(folder.Text);
            Begin();
        }
        catch (Exception error)
        {
            detail = error.Message;
            Invalidate();
        }
    }

    private void Browse()
    {
        using (FolderBrowserDialog dialog = new FolderBrowserDialog())
        {
            dialog.Description = "Choose a folder for All Floors AI";
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            try { folder.Text = InstallTarget.Resolve(dialog.SelectedPath); }
            catch (Exception error) { detail = error.Message; Invalidate(); }
        }
    }

    private void Drag(object sender, MouseEventArgs e)
    {
        if (e.Button != MouseButtons.Left) return;
        ReleaseCapture();
        SendMessage(Handle, 0x00A1, new IntPtr(2), IntPtr.Zero);
    }

    protected override CreateParams CreateParams
    {
        get
        {
            CreateParams form = base.CreateParams;
            form.ClassStyle |= 0x00020000; // A shadow around the borderless window.
            form.Style |= 0x00020000; // Let the taskbar button minimize it.
            return form;
        }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int round = 2;
        try { DwmSetWindowAttribute(Handle, 33, ref round, sizeof(int)); } // Windows 11's round corners.
        catch (DllNotFoundException) { }
        catch (EntryPointNotFoundException) { }
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        using (GraphicsPath glow = new GraphicsPath())
        {
            glow.AddEllipse(Px(-150), Px(-190), Px(520), Px(460));
            using (PathGradientBrush light = new PathGradientBrush(glow))
            {
                light.CenterColor = Color.FromArgb(46, Gold);
                light.SurroundColors = new Color[] { Color.FromArgb(0, Gold) };
                g.FillPath(light, glow);
            }
        }
        g.DrawImage(tower, new Rectangle(Px(32), Px(30), Px(76), Px(76)));
        const TextFormatFlags flow = TextFormatFlags.WordBreak | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix;
        TextRenderer.DrawText(g, heading, headingFont, new Rectangle(Px(30), Px(122), Px(540), Px(42)), Bright,
            TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
        TextRenderer.DrawText(g, detail, textFont, new Rectangle(Px(32), Px(162), Px(536), Px(choosingFolder ? 40 : 90)), Quiet, flow);
        if (drawn >= 0)
        {
            float width = Px(536), top = Px(222), height = Px(6);
            using (SolidBrush track = new SolidBrush(Edge)) FillBar(g, track, Px(32), top, width, height);
            using (SolidBrush bar = new SolidBrush(Gold)) FillBar(g, bar, Px(32), top, Math.Max(height, width * drawn), height);
            TextRenderer.DrawText(g, (int)(drawn * 100 + 0.5f) + "%", textFont, new Rectangle(Px(468), Px(234), Px(100), Px(26)), Quiet,
                TextFormatFlags.Right | TextFormatFlags.NoPadding);
        }
        using (Pen edge = new Pen(Edge)) g.DrawRectangle(edge, 0, 0, Width - 1, Height - 1);
    }

    private static void FillBar(Graphics g, Brush brush, float x, float y, float width, float height)
    {
        using (GraphicsPath path = new GraphicsPath())
        {
            path.AddArc(x, y, height, height, 90, 180);
            path.AddArc(x + width - height, y, height, height, 270, 180);
            path.CloseFigure();
            g.FillPath(brush, path);
        }
    }

    // Draws each state to a file, for the tests on CI and the pictures in pull requests.
    internal static void SavePictures(InstallTarget target, string directory)
    {
        Directory.CreateDirectory(directory);
        using (SetupWindow window = new SetupWindow(target))
        {
            window.onlyPictures = true;
            window.StartPosition = FormStartPosition.Manual;
            window.Location = new Point(-4000, 0);
            window.Show();
            window.ShowInstalling();
            window.drawn = 0.62f;
            window.Save(directory, "installing");
            window.ShowRunning();
            window.Save(directory, "running");
            window.ShowFolder();
            window.Save(directory, "folder");
            window.ShowNoIcon();
            window.Save(directory, "no-icon");
            window.ShowProblem("Another program is using the studio's files. Close it and try again.");
            window.Save(directory, "problem");
        }
    }

    private void Save(string directory, string name)
    {
        using (Bitmap picture = new Bitmap(Width, Height))
        {
            Application.DoEvents();
            DrawToBitmap(picture, new Rectangle(Point.Empty, Size));
            picture.Save(Path.Combine(directory, "setup-" + name + ".png"), ImageFormat.Png);
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            refresh.Dispose();
            tower.Dispose();
            headingFont.Dispose();
            textFont.Dispose();
        }
        base.Dispose(disposing);
    }
}

internal sealed class SetupButton : Button
{
    private readonly Color edge;
    internal bool Link;

    internal SetupButton(Color fill, Color text, Color edge)
    {
        this.edge = edge;
        BackColor = fill;
        ForeColor = text;
        Cursor = Cursors.Hand;
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
    }

    protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); Invalidate(); }
    protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); Invalidate(); }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.Clear(Parent.BackColor);
        bool hover = ClientRectangle.Contains(PointToClient(Cursor.Position));
        Color fill = hover ? ControlPaint.Light(BackColor, 0.25f) : BackColor;
        Rectangle box = new Rectangle(1, 1, Width - 3, Height - 3);
        int round = Math.Max(8, Height / 3);
        using (GraphicsPath path = new GraphicsPath())
        {
            path.AddArc(box.Left, box.Top, round, round, 180, 90);
            path.AddArc(box.Right - round, box.Top, round, round, 270, 90);
            path.AddArc(box.Right - round, box.Bottom - round, round, round, 0, 90);
            path.AddArc(box.Left, box.Bottom - round, round, round, 90, 90);
            path.CloseFigure();
            if (!Link || hover) using (SolidBrush brush = new SolidBrush(fill)) g.FillPath(brush, path);
            if (!Link) using (Pen pen = new Pen(edge)) g.DrawPath(pen, path);
            if (Focused && ShowFocusCues) using (Pen pen = new Pen(Color.White, 2)) g.DrawPath(pen, path);
        }
        TextRenderer.DrawText(g, Text, Font, ClientRectangle, ForeColor,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
    }
}
