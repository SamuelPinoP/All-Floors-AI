using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

// The colors and the picture that setup, the studio's frame and its dialogs share.
// The colors are the studio's own, from frontend/src/styles/tokens.css.
internal static class StudioLook
{
    internal static readonly Color Graphite = Color.FromArgb(26, 26, 29);
    internal static readonly Color Raised = Color.FromArgb(35, 35, 39);
    internal static readonly Color Edge = Color.FromArgb(76, 76, 83);
    internal static readonly Color Line = Color.FromArgb(50, 50, 55);
    internal static readonly Color Bright = Color.FromArgb(243, 241, 237);
    internal static readonly Color Quiet = Color.FromArgb(194, 191, 184);
    internal static readonly Color Gold = Color.FromArgb(233, 183, 107);

    internal static Image Tower()
    {
        using (Stream picture = Assembly.GetExecutingAssembly().GetManifestResourceStream("tower.png")) return new Bitmap(picture);
    }

    internal static void Glow(Graphics g, RectangleF area)
    {
        using (GraphicsPath path = new GraphicsPath())
        {
            path.AddEllipse(area);
            using (PathGradientBrush light = new PathGradientBrush(path))
            {
                light.CenterPoint = new PointF(area.X + area.Width / 2, area.Y + area.Height / 2);
                light.CenterColor = Color.FromArgb(46, Gold);
                light.SurroundColors = new Color[] { Color.FromArgb(0, Gold) };
                g.FillPath(light, path);
            }
        }
    }

    internal static void Bar(Graphics g, Color color, float x, float y, float width, float height)
    {
        using (GraphicsPath path = new GraphicsPath())
        using (SolidBrush brush = new SolidBrush(color))
        {
            path.AddArc(x, y, height, height, 90, 180);
            path.AddArc(x + width - height, y, height, height, 270, 180);
            path.CloseFigure();
            g.FillPath(brush, path);
        }
    }
}

// The small dark window that setup, updates and uninstalling share: the tower, one
// heading, one line of text, a progress bar when there is work and two buttons at most.
internal abstract class StudioDialog : Form
{
    protected static readonly Color Graphite = StudioLook.Graphite;
    protected static readonly Color Edge = StudioLook.Edge;
    protected static readonly Color Bright = StudioLook.Bright;
    protected static readonly Color Quiet = StudioLook.Quiet;
    protected static readonly Color Gold = StudioLook.Gold;

    private readonly float scale;
    private readonly Image tower = StudioLook.Tower();
    private readonly Font headingFont = new Font("Segoe UI Semibold", 19);
    private readonly Font textFont = new Font("Segoe UI", 10.5f);
    private readonly Font closeFont = new Font("Segoe UI", 15);
    private readonly DialogButton main, second, close;
    private readonly Timer refresh = new Timer();
    private Action mainAction, secondAction;
    private string heading = "", detail = "";
    private float drawn = -1; // The bar's length. Below zero there is no bar.
    private double progress;
    protected bool OnlyPictures;

    [DllImport("user32.dll")]
    private static extern bool ReleaseCapture();
    [DllImport("user32.dll")]
    private static extern IntPtr SendMessage(IntPtr window, int message, IntPtr wParam, IntPtr lParam);
    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    protected StudioDialog(string title)
    {
        using (Graphics screen = Graphics.FromHwnd(IntPtr.Zero)) scale = screen.DpiX / 96f;
        Text = title;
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
        close = AddButton("×", false, delegate { Close(); });
        close.AccessibleName = "Close";
        close.Link = true;
        close.Font = closeFont;
        close.SetBounds(Width - Px(46), Px(6), Px(40), Px(36));
        close.Visible = true;
        CancelButton = close;

        refresh.Interval = 33;
        refresh.Tick += delegate
        {
            float next = drawn + ((float)progress - drawn) * 0.3f;
            if (Math.Abs(next - drawn) < 0.0005f) return;
            drawn = next;
            Invalidate(new Rectangle(0, Px(214), Width, Px(48)));
        };
        MouseDown += Drag;
    }

    protected int Px(float value) { return (int)Math.Round(value * scale); }

    protected DialogButton AddButton(string text, bool primary, EventHandler action)
    {
        DialogButton button = new DialogButton(primary ? Gold : Graphite, primary ? Graphite : Bright, primary ? Gold : Edge);
        button.Text = text;
        button.Font = textFont;
        button.Visible = false;
        button.Click += action;
        Controls.Add(button);
        return button;
    }

    // Every state of the window goes through here, so none keeps a button of the one before.
    protected virtual void Present(string title, string text, string mainText, Action onMain, string secondText, Action onSecond)
    {
        heading = title;
        detail = text;
        drawn = -1;
        refresh.Stop();
        mainAction = onMain;
        secondAction = onSecond;
        Place(main, mainText, Px(572));
        Place(second, secondText, mainText == null ? Px(572) : main.Left - Px(10));
        AcceptButton = mainText == null ? null : main;
        if (mainText != null) main.Select();
        AccessibleDescription = title + ". " + text;
        Invalidate();
    }

    protected void PresentWork(string title, string text)
    {
        Present(title, text, null, null, null, null);
        progress = 0;
        drawn = 0;
        refresh.Start();
    }

    // Safe to call from any thread. The timer draws it.
    protected void Report(double value) { progress = value; }

    protected void Explain(string text)
    {
        detail = text;
        Invalidate();
    }

    private void Place(DialogButton button, string text, int right)
    {
        button.Visible = text != null;
        if (text == null) return;
        button.Text = text;
        int width = Math.Max(Px(108), TextRenderer.MeasureText(text, textFont).Width + Px(34));
        button.SetBounds(right - width, Px(272), width, Px(36));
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
        StudioLook.Glow(g, new RectangleF(Px(-150), Px(-190), Px(520), Px(460)));
        g.DrawImage(tower, new Rectangle(Px(32), Px(30), Px(76), Px(76)));
        TextRenderer.DrawText(g, heading, headingFont, new Rectangle(Px(30), Px(122), Px(540), Px(42)), Bright,
            TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
        TextRenderer.DrawText(g, detail, textFont, new Rectangle(Px(32), Px(162), Px(536), Px(96)), Quiet,
            TextFormatFlags.WordBreak | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
        if (drawn >= 0)
        {
            float width = Px(536), top = Px(222), height = Px(6);
            StudioLook.Bar(g, Edge, Px(32), top, width, height);
            StudioLook.Bar(g, Gold, Px(32), top, Math.Max(height, width * drawn), height);
            TextRenderer.DrawText(g, (int)(drawn * 100 + 0.5f) + "%", textFont, new Rectangle(Px(468), Px(234), Px(100), Px(26)), Quiet,
                TextFormatFlags.Right | TextFormatFlags.NoPadding);
        }
        using (Pen edge = new Pen(Edge)) g.DrawRectangle(edge, 0, 0, Width - 1, Height - 1);
    }

    // Pictures of each state, for the tests on CI and for pull requests.
    protected void PreparePictures()
    {
        OnlyPictures = true;
        StartPosition = FormStartPosition.Manual;
        Location = new Point(-4000, 0);
        Show();
    }

    protected void SavePicture(string directory, string name)
    {
        refresh.Stop();
        if (drawn >= 0) { drawn = 0.62f; Invalidate(); }
        Application.DoEvents();
        Directory.CreateDirectory(directory);
        using (Bitmap picture = new Bitmap(Width, Height))
        {
            DrawToBitmap(picture, new Rectangle(Point.Empty, Size));
            picture.Save(Path.Combine(directory, name + ".png"), ImageFormat.Png);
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
            closeFont.Dispose();
        }
        base.Dispose(disposing);
    }
}

internal sealed class DialogButton : Button
{
    private readonly Color edge;
    internal bool Link;

    internal DialogButton(Color fill, Color text, Color edge)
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
