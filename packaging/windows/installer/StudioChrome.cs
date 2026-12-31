using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;

// What the studio's window does itself, because Windows draws no title bar for it.
internal static class WindowBar
{
    internal const int MaximizeSpot = 9;

    [DllImport("user32.dll")]
    internal static extern bool ReleaseCapture();

    [DllImport("user32.dll")]
    internal static extern IntPtr SendMessage(IntPtr window, int message, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern uint GetDpiForWindow(IntPtr window);

    [StructLayout(LayoutKind.Sequential)]
    private struct Tracking { internal int Size; internal uint Flags; internal IntPtr Window; internal uint Hover; }

    [DllImport("user32.dll")]
    private static extern bool TrackMouseEvent(ref Tracking tracking);

    // Windows says when the pointer leaves a button that it counts as its own.
    internal static void TellWhenGone(IntPtr window)
    {
        Tracking tracking = new Tracking();
        tracking.Size = Marshal.SizeOf(typeof(Tracking));
        tracking.Flags = 0x12; // Leaving, outside of the window's own area.
        tracking.Window = window;
        TrackMouseEvent(ref tracking);
    }

    internal static void ToggleMaximize(Form owner)
    {
        owner.WindowState = owner.WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
    }

    // Moves the window with the pointer, as a title bar does. Two presses make it larger or smaller.
    internal static void Drag(Form owner, MouseEventArgs e)
    {
        if (e.Button != MouseButtons.Left) return;
        if (e.Clicks > 1) { ToggleMaximize(owner); return; }
        ReleaseCapture();
        SendMessage(owner.Handle, 0x00A1, new IntPtr(2), IntPtr.Zero);
    }

    internal static float ScaleOf(Control control)
    {
        try { return GetDpiForWindow(control.Handle) / 96f; }
        catch (EntryPointNotFoundException) { }
        catch (DllNotFoundException) { }
        using (Graphics screen = control.CreateGraphics()) return screen.DpiX / 96f;
    }
}

// Minimize, maximize and close. They stand over the right end of the page's own top bar, and are the window's
// own, so they also work while the studio starts, when its page fails and when it hangs.
internal sealed class WindowButtons : Panel
{
    private readonly Form owner;
    private readonly ChromeButton maximize, closeButton, minimizeButton;
    private readonly ToolTip tips = new ToolTip();
    private float scale = 1;
    private int bar; // How high the page's bar is, in pixels of the screen. 0 until it says so.

    internal WindowButtons(Form owner)
    {
        this.owner = owner;
        BackColor = StudioLook.Graphite;
        AccessibleName = "Window";
        closeButton = AddButton("Close", "close", delegate { owner.Close(); });
        maximize = AddButton("Maximize", "maximize", delegate { WindowBar.ToggleMaximize(owner); });
        maximize.Snaps = true;
        minimizeButton = AddButton("Minimize", "minimize", delegate { owner.WindowState = FormWindowState.Minimized; });
        SetScale(WindowBar.ScaleOf(owner));
        owner.Resize += delegate
        {
            bool full = owner.WindowState == FormWindowState.Maximized;
            maximize.Glyph = full ? "restore" : "maximize";
            maximize.AccessibleName = full ? "Restore" : "Maximize";
            maximize.Invalidate();
            Arrange();
        };
    }

    internal void SetScale(float value)
    {
        scale = value;
        Arrange();
    }

    internal void SetBar(int height)
    {
        bar = height;
        Arrange();
    }

    private void Arrange()
    {
        if (minimizeButton == null || owner.WindowState == FormWindowState.Minimized) return;
        int width = (int)(46 * scale), usual = (int)(34 * scale);
        int height = bar == 0 ? usual : Math.Max(usual, Math.Min((int)(140 * scale), bar));
        Rectangle room = owner.DisplayRectangle;
        SetBounds(room.Right - 3 * width, room.Top, 3 * width, height);
        ChromeButton[] buttons = { minimizeButton, maximize, closeButton };
        for (int i = 0; i < buttons.Length; i++)
        {
            buttons[i].Scaling = scale;
            // The line under the bar goes on below the buttons.
            buttons[i].SetBounds(i * width, 0, width, height - 1);
        }
        Invalidate();
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        using (Pen line = new Pen(StudioLook.Line)) e.Graphics.DrawLine(line, 0, Height - 1, Width, Height - 1);
    }

    private ChromeButton AddButton(string name, string glyph, Action action)
    {
        ChromeButton button = new ChromeButton(glyph);
        button.AccessibleName = name;
        button.Click += delegate { action(); };
        if (glyph != "maximize") tips.SetToolTip(button, name); // Windows 11 shows its layouts there.
        Controls.Add(button);
        return button;
    }

    // For the test on CI: what a person presses, and what Windows asks before it shows its layouts.
    internal void Check()
    {
        FormWindowState original = owner.WindowState;
        Rectangle middle = maximize.RectangleToScreen(maximize.ClientRectangle);
        IntPtr spot = new IntPtr((middle.Y + middle.Height / 2) << 16 | (middle.X + middle.Width / 2) & 0xFFFF);
        if (WindowBar.SendMessage(maximize.Handle, 0x0084, IntPtr.Zero, spot).ToInt64() != WindowBar.MaximizeSpot)
            throw new InvalidOperationException("Windows doesn't know where the maximize button is.");
        for (int round = 0; round < 2; round++)
        {
            Size before = owner.Size;
            Press(spot);
            if (owner.WindowState == original) throw new InvalidOperationException("Maximize or restore did not respond.");
            Press(spot);
            if (owner.WindowState != original) throw new InvalidOperationException("The window did not go back to how it was.");
            minimizeButton.PerformClick();
            if (owner.WindowState != FormWindowState.Minimized) throw new InvalidOperationException("Minimize did not respond.");
            owner.WindowState = original;
            if (owner.Size != before) throw new InvalidOperationException("The window came back in another size.");
        }
        if (Bottom > owner.ClientSize.Height || Right > owner.ClientSize.Width) throw new InvalidOperationException("The window's buttons are out of sight.");
    }

    private void Press(IntPtr spot)
    {
        WindowBar.SendMessage(maximize.Handle, 0x00A1, new IntPtr(WindowBar.MaximizeSpot), spot);
        WindowBar.SendMessage(maximize.Handle, 0x00A2, new IntPtr(WindowBar.MaximizeSpot), spot);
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
    internal float Scaling = 1;
    internal bool Snaps; // Windows 11 shows its layouts for the window over this one.
    private bool over, pressed;

    internal ChromeButton(string glyph)
    {
        Glyph = glyph;
        TabStop = true;
        BackColor = StudioLook.Graphite;
        ForeColor = StudioLook.Bright;
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
    }

    // Windows shows its layouts over what answers that it is the maximize button, and then keeps the pointer's
    // presses there for itself. So this button takes them the way Windows sends them.
    protected override void WndProc(ref Message message)
    {
        const int hitTest = 0x0084, moved = 0x00A0, down = 0x00A1, up = 0x00A2, twice = 0x00A3, gone = 0x02A2;
        if (Snaps)
            switch (message.Msg)
            {
                case hitTest: message.Result = new IntPtr(WindowBar.MaximizeSpot); return;
                case moved: if (!over) { over = true; WindowBar.TellWhenGone(Handle); Invalidate(); } break;
                case gone: over = pressed = false; Invalidate(); break;
                case down: case twice: pressed = true; Invalidate(); return;
                case up: if (pressed) { pressed = false; Invalidate(); PerformClick(); } return;
            }
        base.WndProc(ref message);
    }

    protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); Invalidate(); }
    protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); Invalidate(); }
    protected override void OnGotFocus(EventArgs e) { base.OnGotFocus(e); Invalidate(); }
    protected override void OnLostFocus(EventArgs e) { base.OnLostFocus(e); Invalidate(); }

    protected override void OnPaint(PaintEventArgs e)
    {
        Graphics g = e.Graphics;
        bool hover = over || ClientRectangle.Contains(PointToClient(Cursor.Position));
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
            if (Focused && ShowFocusCues) g.DrawRectangle(pen, -18, -12, 36, 24);
        }
    }
}

// What the person sees until the first world is on the screen, and while a new version is on its way.
internal sealed class StudioLoadingScreen : Control
{
    private readonly Timer animation = new Timer();
    private readonly Image tower = StudioLook.Tower();
    private Font titleFont, textFont;
    private float scale = 1, target, drawn;
    private string message = "Starting the studio", detail = "";
    private readonly DialogButton link;
    private Action skip;

    internal StudioLoadingScreen()
    {
        Dock = DockStyle.Fill;
        AccessibleName = "All Floors AI is starting";
        SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer
            | ControlStyles.ResizeRedraw, true);
        link = new DialogButton(StudioLook.Graphite, StudioLook.Quiet, StudioLook.Edge);
        link.Link = true;
        link.Visible = false;
        link.Click += delegate { if (skip != null) skip(); };
        Controls.Add(link);
        MouseDown += delegate(object sender, MouseEventArgs e) { WindowBar.Drag(FindForm(), e); };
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
        SetScale(WindowBar.ScaleOf(this));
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
        link.Font = textFont;
        PlaceLink();
        Invalidate();
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        PlaceLink();
    }

    private void PlaceLink()
    {
        int width = TextRenderer.MeasureText(link.Text, textFont).Width + (int)(34 * scale);
        link.SetBounds((Width - width) / 2, Height / 2 + (int)(122 * scale), width, (int)(36 * scale));
    }

    // A newer version comes first: how far it is, and a way to open the studio meanwhile.
    internal void SetUpdate(string text, double share, string below, string linkText, Action onLink)
    {
        if (detail.Length == 0) drawn = 0;
        target = (float)share;
        message = text;
        detail = below;
        skip = onLink;
        if (link.Text != linkText) { link.Text = linkText; PlaceLink(); }
        link.Visible = onLink != null;
        AccessibleDescription = text + " " + below;
        Invalidate();
    }

    // Back to starting, for example when the new version didn't come.
    internal void EndUpdate()
    {
        detail = "";
        skip = null;
        link.Visible = false;
    }

    internal bool Updating { get { return detail.Length > 0; } }

    // For the test on CI, which keeps a picture of it.
    internal static void SavePictures(string directory)
    {
        using (StudioLoadingScreen screen = new StudioLoadingScreen())
        {
            screen.Dock = DockStyle.None;
            screen.Size = new Size(1440, 900);
            screen.SetUpdate("Version 9.9.9 is out. Getting it: 34%", 0.34, "The studio opens with it by itself. Your worlds stay as they are.",
                "Open the studio meanwhile", delegate { });
            screen.drawn = 0.34f;
            using (Bitmap picture = new Bitmap(screen.Width, screen.Height))
            {
                screen.DrawToBitmap(picture, screen.ClientRectangle);
                picture.Save(System.IO.Path.Combine(directory, "update-downloading.png"), System.Drawing.Imaging.ImageFormat.Png);
            }
        }
    }

    internal void SetStage(float value, string text)
    {
        if (Updating) return;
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
        if (Updating) TextRenderer.DrawText(g, detail, textFont, new Rectangle(0, (int)(top + 204 * scale), Width, (int)(24 * scale)), StudioLook.Quiet, center);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) { animation.Dispose(); tower.Dispose(); titleFont.Dispose(); textFont.Dispose(); }
        base.Dispose(disposing);
    }
}
