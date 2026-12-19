using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;

internal static class StudioWindowControls
{
    [DllImport("user32.dll")]
    internal static extern bool ReleaseCapture();

    [DllImport("user32.dll")]
    internal static extern IntPtr SendMessage(IntPtr window, int message, IntPtr wParam, IntPtr lParam);
}

internal sealed class StudioTitleBar : Panel
{
    private readonly Form owner;
    private readonly ChromeButton maximize;
    private ChromeButton closeButton, minimizeButton, helpButton;
    private readonly ToolTip tips = new ToolTip();
    private static readonly Color BarColor = Color.FromArgb(25, 38, 58);

    internal StudioTitleBar(Form owner, Action showNotices, Action setupModel)
    {
        this.owner = owner;
        Height = 38;
        Dock = DockStyle.Top;
        BackColor = BarColor;
        DoubleBuffered = true;
        Cursor = Cursors.Default;
        Label title = new Label();
        title.Text = "All Floors AI";
        title.Font = new Font("Segoe UI", 10, FontStyle.Bold);
        title.ForeColor = Color.FromArgb(238, 243, 255);
        title.BackColor = BarColor;
        title.AutoSize = true;
        title.Location = new Point(43, 9);
        Controls.Add(title);
        Label context = new Label();
        context.Text = "LOCAL STUDIO";
        context.Font = new Font("Segoe UI", 7, FontStyle.Bold);
        context.ForeColor = Color.FromArgb(160, 177, 207);
        context.BackColor = BarColor;
        context.AutoSize = true;
        context.Location = new Point(145, 12);
        Controls.Add(context);
        MouseDown += DragWindow;
        MouseDoubleClick += ToggleWindow;
        title.MouseDown += DragWindow;
        title.MouseDoubleClick += ToggleWindow;
        context.MouseDown += DragWindow;
        context.MouseDoubleClick += ToggleWindow;

        closeButton = AddButton("Close", "close", delegate { owner.Close(); });
        maximize = AddButton("Maximize", "maximize", delegate { ToggleMaximize(); });
        minimizeButton = AddButton("Minimize", "minimize", delegate { owner.WindowState = FormWindowState.Minimized; });
        ContextMenuStrip help = new ContextMenuStrip();
        help.Items.Add("Set up local AI…", null, delegate { setupModel(); });
        help.Items.Add("Third-party notices", null, delegate { showNotices(); });
        Disposed += delegate { help.Dispose(); };
        helpButton = AddButton("Studio help", "help", delegate { help.Show(helpButton, new Point(0, helpButton.Height)); });
        ArrangeButtons();
        owner.Resize += delegate
        {
            maximize.Glyph = owner.WindowState == FormWindowState.Maximized ? "restore" : "maximize";
            maximize.AccessibleName = owner.WindowState == FormWindowState.Maximized ? "Restore" : "Maximize";
            tips.SetToolTip(maximize, maximize.AccessibleName);
            maximize.Invalidate();
        };
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        ArrangeButtons();
    }

    private void ArrangeButtons()
    {
        if (closeButton == null || maximize == null || minimizeButton == null || helpButton == null) return;
        ChromeButton[] buttons = { closeButton, maximize, minimizeButton, helpButton };
        for (int i = 0; i < buttons.Length; i++)
            buttons[i].SetBounds(Width - (i + 1) * 46, 0, 46, Height - 1);
    }

    internal void CheckWindowControls()
    {
        FormWindowState original = owner.WindowState;
        maximize.PerformClick();
        if (owner.WindowState == original) throw new InvalidOperationException("Maximize or restore did not respond.");
        maximize.PerformClick();
        minimizeButton.PerformClick();
        if (owner.WindowState != FormWindowState.Minimized) throw new InvalidOperationException("Minimize did not respond.");
        owner.WindowState = original;
    }

    private ChromeButton AddButton(string name, string glyph, Action action)
    {
        ChromeButton button = new ChromeButton(glyph);
        button.AccessibleName = name;
        button.Click += delegate { action(); };
        tips.SetToolTip(button, name);
        Controls.Add(button);
        return button;
    }

    private void ToggleMaximize()
    {
        owner.WindowState = owner.WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
    }

    private void DragWindow(object sender, MouseEventArgs e)
    {
        if (e.Button != MouseButtons.Left || e.Clicks > 1) return;
        StudioWindowControls.ReleaseCapture();
        StudioWindowControls.SendMessage(owner.Handle, 0x00A1, new IntPtr(2), IntPtr.Zero);
    }

    private void ToggleWindow(object sender, MouseEventArgs e)
    {
        if (e.Button == MouseButtons.Left) ToggleMaximize();
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        Graphics g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        using (SolidBrush mark = new SolidBrush(Color.FromArgb(168, 184, 255)))
        using (Pen line = new Pen(Color.FromArgb(27, 39, 65), 1.5f))
        {
            Point[] hex = { new Point(24, 5), new Point(36, 12), new Point(36, 25),
                new Point(24, 32), new Point(12, 25), new Point(12, 12) };
            g.FillPolygon(mark, hex);
            g.DrawPolygon(line, hex);
            g.DrawLines(line, new Point[] { new Point(12, 12), new Point(24, 19), new Point(36, 12) });
            g.DrawLine(line, 24, 19, 24, 32);
        }
        using (Pen border = new Pen(Color.FromArgb(52, 68, 91))) g.DrawLine(border, 0, Height - 1, Width, Height - 1);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) tips.Dispose();
        base.Dispose(disposing);
    }
}

internal sealed class ChromeButton : Button
{
    internal string Glyph;
    internal ChromeButton(string glyph)
    {
        Glyph = glyph;
        Width = 46;
        FlatStyle = FlatStyle.Flat;
        FlatAppearance.BorderSize = 0;
        TabStop = true;
        BackColor = Color.FromArgb(25, 38, 58);
        ForeColor = Color.FromArgb(213, 224, 247);
        Cursor = Cursors.Hand;
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
    }

    protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); Invalidate(); }
    protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); Invalidate(); }
    protected override void OnGotFocus(EventArgs e) { base.OnGotFocus(e); Invalidate(); }
    protected override void OnLostFocus(EventArgs e) { base.OnLostFocus(e); Invalidate(); }

    protected override void OnPaint(PaintEventArgs e)
    {
        bool hover = ClientRectangle.Contains(PointToClient(Cursor.Position));
        Color background = hover ? (Glyph == "close" ? Color.FromArgb(183, 64, 79) : Color.FromArgb(48, 64, 90)) : BackColor;
        e.Graphics.Clear(background);
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        e.Graphics.TranslateTransform(Width / 2f, Height / 2f);
        using (Pen pen = new Pen(ForeColor, 1.5f))
        {
            pen.StartCap = LineCap.Round;
            pen.EndCap = LineCap.Round;
            if (Glyph == "close") { e.Graphics.DrawLine(pen, -5, -5, 5, 5); e.Graphics.DrawLine(pen, 5, -5, -5, 5); }
            else if (Glyph == "minimize") e.Graphics.DrawLine(pen, -6, 3, 6, 3);
            else if (Glyph == "maximize") e.Graphics.DrawRectangle(pen, -5, -5, 10, 10);
            else if (Glyph == "restore") { e.Graphics.DrawRectangle(pen, -3, -6, 9, 9); e.Graphics.DrawRectangle(pen, -6, -3, 9, 9); }
            else if (Glyph == "help") { e.Graphics.DrawEllipse(pen, -7, -7, 14, 14); e.Graphics.DrawString("?", Font, Brushes.White, -4, -8); }
            if (Focused) e.Graphics.DrawRectangle(pen, -19, -14, 38, 28);
        }
    }
}

internal sealed class StudioLoadingScreen : Control
{
    private readonly Timer animation = new Timer();
    private int stage;
    private int tick;
    private string message = "Preparing your workspace";

    internal StudioLoadingScreen()
    {
        Dock = DockStyle.Fill;
        AccessibleName = "All Floors AI startup progress";
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer
            | ControlStyles.ResizeRedraw, true);
        animation.Interval = 40;
        animation.Tick += delegate { tick = (tick + 1) % 100; Invalidate(); };
        animation.Start();
    }

    internal void SetStage(int value, string text)
    {
        stage = Math.Max(0, Math.Min(4, value));
        message = text;
        AccessibleDescription = text;
        Invalidate();
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        if (Width < 1 || Height < 1) return;
        Graphics g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        using (LinearGradientBrush bg = new LinearGradientBrush(ClientRectangle, Color.FromArgb(17, 27, 44),
            Color.FromArgb(32, 45, 70), 35f)) g.FillRectangle(bg, ClientRectangle);
        using (Pen grid = new Pen(Color.FromArgb(17, 160, 181, 240)))
        {
            for (int x = Width / 2 % 48; x < Width; x += 48) g.DrawLine(grid, x, 0, x, Height);
            for (int y = Height / 2 % 48; y < Height; y += 48) g.DrawLine(grid, 0, y, Width, y);
        }
        int width = Math.Min(400, Math.Max(100, Width - 50));
        int x0 = (Width - width) / 2, y0 = Height / 2 - 112;
        using (SolidBrush mark = new SolidBrush(Color.FromArgb(169, 184, 255)))
        using (Pen edge = new Pen(Color.FromArgb(32, 46, 74), 2))
        {
            Point[] hex = { new Point(Width / 2, y0), new Point(Width / 2 + 25, y0 + 14),
                new Point(Width / 2 + 25, y0 + 42), new Point(Width / 2, y0 + 56),
                new Point(Width / 2 - 25, y0 + 42), new Point(Width / 2 - 25, y0 + 14) };
            g.FillPolygon(mark, hex);
            g.DrawLines(edge, new Point[] { hex[5], new Point(Width / 2, y0 + 28), hex[1] });
            g.DrawLine(edge, Width / 2, y0 + 28, Width / 2, y0 + 56);
        }
        using (Font title = new Font("Segoe UI", 22, FontStyle.Bold))
        using (Font detail = new Font("Segoe UI", 10))
        {
            TextRenderer.DrawText(g, "All Floors AI", title, new Rectangle(x0, y0 + 68, width, 40),
                Color.FromArgb(239, 244, 255), TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding);
            TextRenderer.DrawText(g, message, detail, new Rectangle(x0, y0 + 117, width, 24),
                Color.FromArgb(185, 199, 228), TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding);
            Rectangle track = new Rectangle(x0, y0 + 153, width, 6);
            using (SolidBrush dark = new SolidBrush(Color.FromArgb(55, 72, 105))) g.FillRectangle(dark, track);
            int filled = width * stage / 4;
            if (filled > 0)
            {
                using (LinearGradientBrush fill = new LinearGradientBrush(new Rectangle(x0, track.Y, filled, 6),
                    Color.FromArgb(140, 161, 255), Color.FromArgb(170, 232, 218), 0f))
                    g.FillRectangle(fill, x0, track.Y, filled, 6);
            }
            if (stage < 4)
            {
                int pulse = x0 + filled + (width - filled) * tick / 100;
                using (SolidBrush glint = new SolidBrush(Color.FromArgb(170, 183, 202, 255)))
                    g.FillRectangle(glint, pulse, track.Y, Math.Min(8, x0 + width - pulse), 6);
            }
            TextRenderer.DrawText(g, "STARTUP  ·  " + stage + " / 4 STAGES", detail,
                new Rectangle(x0, y0 + 171, width, 24), Color.FromArgb(143, 161, 194),
                TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding);
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) animation.Dispose();
        base.Dispose(disposing);
    }
}
