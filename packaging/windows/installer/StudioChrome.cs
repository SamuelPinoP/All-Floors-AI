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

    [DllImport("user32.dll")]
    private static extern uint GetDpiForWindow(IntPtr window);

    internal static float ScaleOf(Control control)
    {
        try { return GetDpiForWindow(control.Handle) / 96f; }
        catch (EntryPointNotFoundException) { }
        catch (DllNotFoundException) { }
        using (Graphics screen = control.CreateGraphics()) return screen.DpiX / 96f;
    }
}

internal sealed class StudioTitleBar : Panel
{
    private readonly Form owner;
    private readonly ChromeButton maximize, closeButton, minimizeButton, helpButton;
    private readonly ToolTip tips = new ToolTip();
    private readonly Image tower = StudioLook.Tower();
    private Font font;
    private float scale = 1;

    internal StudioTitleBar(Form owner, Action showNotices, Action openLocalAi)
    {
        this.owner = owner;
        Dock = DockStyle.Top;
        BackColor = StudioLook.Graphite;
        DoubleBuffered = true;
        AccessibleName = "All Floors AI";
        MouseDown += DragWindow;
        MouseDoubleClick += delegate(object sender, MouseEventArgs e) { if (e.Button == MouseButtons.Left) ToggleMaximize(); };

        closeButton = AddButton("Close", "close", delegate { owner.Close(); });
        maximize = AddButton("Maximize", "maximize", delegate { ToggleMaximize(); });
        minimizeButton = AddButton("Minimize", "minimize", delegate { owner.WindowState = FormWindowState.Minimized; });
        ContextMenuStrip help = new ContextMenuStrip();
        help.Items.Add("Local AI", null, delegate { openLocalAi(); });
        help.Items.Add("Third-party notices", null, delegate { showNotices(); });
        Disposed += delegate { help.Dispose(); };
        helpButton = AddButton("Studio help", "help", delegate { help.Show(helpButton, new Point(0, helpButton.Height)); });
        SetScale(StudioWindowControls.ScaleOf(owner));
        owner.Resize += delegate
        {
            bool full = owner.WindowState == FormWindowState.Maximized;
            maximize.Glyph = full ? "restore" : "maximize";
            maximize.AccessibleName = full ? "Restore" : "Maximize";
            tips.SetToolTip(maximize, maximize.AccessibleName);
            maximize.Invalidate();
        };
    }

    internal void SetScale(float value)
    {
        scale = value;
        if (font != null) font.Dispose();
        font = new Font("Segoe UI", 12.5f * scale, GraphicsUnit.Pixel);
        Height = (int)(34 * scale);
        ArrangeButtons();
        Invalidate();
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        ArrangeButtons();
    }

    private void ArrangeButtons()
    {
        if (helpButton == null) return;
        ChromeButton[] buttons = { closeButton, maximize, minimizeButton, helpButton };
        int width = (int)(46 * scale);
        for (int i = 0; i < buttons.Length; i++)
        {
            buttons[i].Scaling = scale;
            buttons[i].SetBounds(Width - (i + 1) * width, 0, width, Height - 1);
        }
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

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        Graphics g = e.Graphics;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        float size = 20 * scale;
        g.DrawImage(tower, 12 * scale, (Height - size) / 2, size, size);
        TextRenderer.DrawText(g, "All Floors AI", font, new Rectangle((int)(41 * scale), 0, (int)(200 * scale), Height), StudioLook.Quiet,
            TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
        using (Pen border = new Pen(Color.FromArgb(38, 40, 43))) g.DrawLine(border, 0, Height - 1, Width, Height - 1);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) { tips.Dispose(); tower.Dispose(); if (font != null) font.Dispose(); }
        base.Dispose(disposing);
    }
}

internal sealed class ChromeButton : Button
{
    internal string Glyph;
    internal float Scaling = 1;

    internal ChromeButton(string glyph)
    {
        Glyph = glyph;
        TabStop = true;
        BackColor = StudioLook.Graphite;
        ForeColor = StudioLook.Bright;
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
    }

    protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); Invalidate(); }
    protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); Invalidate(); }
    protected override void OnGotFocus(EventArgs e) { base.OnGotFocus(e); Invalidate(); }
    protected override void OnLostFocus(EventArgs e) { base.OnLostFocus(e); Invalidate(); }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        bool hover = ClientRectangle.Contains(PointToClient(Cursor.Position));
        g.Clear(!hover ? BackColor : Glyph == "close" ? Color.FromArgb(196, 60, 52) : Color.FromArgb(48, 50, 54));
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TranslateTransform(Width / 2f, Height / 2f);
        g.ScaleTransform(Scaling, Scaling);
        using (Pen pen = new Pen(ForeColor, 1.1f))
        {
            if (Glyph == "close") { g.DrawLine(pen, -5, -5, 5, 5); g.DrawLine(pen, 5, -5, -5, 5); }
            else if (Glyph == "minimize") g.DrawLine(pen, -5, 0, 5, 0);
            else if (Glyph == "maximize") g.DrawRectangle(pen, -5, -5, 10, 10);
            else if (Glyph == "restore")
            {
                g.DrawRectangle(pen, -5, -3, 8, 8);
                g.DrawLines(pen, new PointF[] { new PointF(-3, -3), new PointF(-3, -5), new PointF(5, -5), new PointF(5, 3), new PointF(3, 3) });
            }
            else if (Glyph == "help")
            {
                // Three dots: the menu holds more than help.
                using (SolidBrush dot = new SolidBrush(ForeColor))
                    for (int i = -1; i <= 1; i++) g.FillEllipse(dot, i * 5 - 1.2f, -1.2f, 2.4f, 2.4f);
            }
            if (Focused && ShowFocusCues) g.DrawRectangle(pen, -18, -12, 36, 24);
        }
    }
}

// What the person sees until the first world is on the screen.
internal sealed class StudioLoadingScreen : Control
{
    private readonly Timer animation = new Timer();
    private readonly Image tower = StudioLook.Tower();
    private Font titleFont, textFont;
    private float scale = 1, target, drawn;
    private string message = "Starting the studio";

    internal StudioLoadingScreen()
    {
        Dock = DockStyle.Fill;
        AccessibleName = "All Floors AI is starting";
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer
            | ControlStyles.ResizeRedraw, true);
        SetScale(1);
        animation.Interval = 33;
        animation.Tick += delegate
        {
            // The bar moves toward the next real step and slows down near it.
            drawn += (target - drawn) * 0.12f;
            Invalidate(new Rectangle(0, Height / 2 + (int)(60 * scale), Width, (int)(40 * scale)));
        };
        animation.Start();
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        SetScale(StudioWindowControls.ScaleOf(this));
    }

    protected override void OnVisibleChanged(EventArgs e)
    {
        base.OnVisibleChanged(e);
        animation.Enabled = Visible;
    }

    internal void SetScale(float value)
    {
        scale = value;
        if (titleFont != null) { titleFont.Dispose(); textFont.Dispose(); }
        titleFont = new Font("Segoe UI Semibold", 27 * scale, GraphicsUnit.Pixel);
        textFont = new Font("Segoe UI", 14 * scale, GraphicsUnit.Pixel);
        Invalidate();
    }

    internal void SetStage(float value, string text)
    {
        target = value;
        message = text;
        AccessibleDescription = text;
        Invalidate();
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        if (Width < 1 || Height < 1) return;
        Graphics g = e.Graphics;
        g.Clear(StudioLook.Graphite);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        float middle = Width / 2f, top = Height / 2f - 110 * scale;
        StudioLook.Glow(g, new RectangleF(middle - 380 * scale, top - 240 * scale, 760 * scale, 580 * scale));
        g.DrawImage(tower, middle - 48 * scale, top, 96 * scale, 96 * scale);
        TextFormatFlags center = TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding;
        TextRenderer.DrawText(g, "All Floors AI", titleFont, new Rectangle(0, (int)(top + 112 * scale), Width, (int)(40 * scale)), StudioLook.Bright, center);
        TextRenderer.DrawText(g, message, textFont, new Rectangle(0, (int)(top + 152 * scale), Width, (int)(24 * scale)), StudioLook.Quiet, center);
        float length = Math.Min(260 * scale, Width - 40), height = 4 * scale;
        StudioLook.Bar(g, StudioLook.Edge, middle - length / 2, top + 190 * scale, length, height);
        StudioLook.Bar(g, StudioLook.Gold, middle - length / 2, top + 190 * scale, Math.Max(height, length * drawn), height);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) { animation.Dispose(); tower.Dispose(); titleFont.Dispose(); textFont.Dispose(); }
        base.Dispose(disposing);
    }
}
