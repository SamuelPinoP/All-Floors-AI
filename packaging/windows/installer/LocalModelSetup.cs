using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed class LocalModelSetup : Form
{
    private readonly string folder;
    private readonly Label status = new Label();
    private readonly ProgressBar progress = new ProgressBar();
    private readonly Button download = new Button();
    private readonly Button later = new Button();
    private Process worker;
    private bool running;
    private bool closeAfterPause;

    internal LocalModelSetup(string folder)
    {
        this.folder = folder;
        Text = "All Floors AI · Local AI setup";
        StartPosition = FormStartPosition.CenterParent;
        FormBorderStyle = FormBorderStyle.None;
        MaximizeBox = false;
        MinimizeBox = false;
        ClientSize = new Size(540, 290);
        BackColor = Color.FromArgb(25, 38, 58);
        ForeColor = Color.FromArgb(238, 243, 255);
        Font = new Font("Segoe UI", 10);

        Label context = new Label();
        context.Text = "ALL FLOORS AI  /  LOCAL SETUP";
        context.Font = new Font("Segoe UI", 8, FontStyle.Bold);
        context.ForeColor = Color.FromArgb(160, 177, 207);
        context.SetBounds(28, 15, 390, 20);
        Controls.Add(context);
        Button close = new Button();
        close.Text = "×";
        close.AccessibleName = "Close setup";
        close.Font = new Font("Segoe UI", 15);
        close.FlatStyle = FlatStyle.Flat;
        close.FlatAppearance.BorderSize = 0;
        close.SetBounds(490, 5, 42, 36);
        close.Click += delegate { Close(); };
        Controls.Add(close);
        Paint += delegate(object sender, PaintEventArgs e)
        {
            using (Pen border = new Pen(Color.FromArgb(74, 94, 128)))
            {
                e.Graphics.DrawRectangle(border, 0, 0, Width - 1, Height - 1);
                e.Graphics.DrawLine(border, 0, 42, Width, 42);
            }
        };

        Label heading = new Label();
        heading.Text = "Set up local AI";
        heading.Font = new Font("Segoe UI", 20, FontStyle.Bold);
        heading.SetBounds(26, 53, 490, 42);
        Controls.Add(heading);
        Label description = new Label();
        description.Text = "Download the optional Qwen model and runtime to this PC. " +
            "Allow about 10 GB of free disk space. You can also use the studio without AI.";
        description.ForeColor = Color.FromArgb(188, 202, 226);
        description.SetBounds(28, 102, 482, 58);
        Controls.Add(description);
        status.Text = "Downloads run only when you choose Download.";
        status.SetBounds(28, 163, 480, 24);
        status.ForeColor = Color.FromArgb(188, 202, 226);
        Controls.Add(status);
        progress.SetBounds(28, 194, 484, 10);
        progress.Style = ProgressBarStyle.Continuous;
        Controls.Add(progress);
        download.Text = "Download local AI";
        download.SetBounds(28, 228, 180, 38);
        download.BackColor = Color.FromArgb(170, 185, 255);
        download.ForeColor = Color.FromArgb(23, 34, 54);
        download.FlatStyle = FlatStyle.Flat;
        download.FlatAppearance.BorderSize = 0;
        download.Click += BeginDownload;
        Controls.Add(download);
        later.Text = "Use studio without AI";
        later.SetBounds(222, 228, 206, 38);
        later.FlatStyle = FlatStyle.Flat;
        later.FlatAppearance.BorderColor = Color.FromArgb(75, 94, 128);
        later.Click += delegate { if (running) Pause(); else { DialogResult = DialogResult.Cancel; Close(); } };
        Controls.Add(later);
        FormClosing += delegate(object sender, FormClosingEventArgs e)
        {
            if (running) { e.Cancel = true; closeAfterPause = true; Pause(); }
        };
    }

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if (keyData == Keys.Escape) { Close(); return true; }
        return base.ProcessCmdKey(ref msg, keyData);
    }

    private void Pause()
    {
        later.Enabled = false;
        status.Text = "Pausing download. Your partial files will be kept.";
        try { if (worker != null && !worker.HasExited) { worker.StandardInput.Write("x"); worker.StandardInput.Flush(); } }
        catch (IOException) { }
        catch (InvalidOperationException) { }
    }

    private async void BeginDownload(object sender, EventArgs e)
    {
        if (running) return;
        running = true;
        download.Enabled = false;
        later.Text = "Pause download";
        status.Text = "Starting the local download";
        progress.Style = ProgressBarStyle.Marquee;
        string error = null;
        int code = 1;
        try
        {
            ProcessStartInfo start = new ProcessStartInfo(Path.Combine(folder, "python", "python.exe"),
                "-c \"import sys;sys.path.insert(0,'backend');from app.first_run_model import main;sys.exit(main())\"");
            start.WorkingDirectory = folder;
            start.UseShellExecute = false;
            start.CreateNoWindow = true;
            start.RedirectStandardInput = true;
            start.RedirectStandardOutput = true;
            start.RedirectStandardError = true;
            worker = new Process();
            worker.StartInfo = start;
            worker.Start();
            Process owned = worker;
            await Task.Run(delegate
            {
                Task<string> errors = owned.StandardError.ReadToEndAsync();
                string line;
                while ((line = owned.StandardOutput.ReadLine()) != null)
                {
                    string[] parts = line.Split(new char[] { '\t' }, 4);
                    if (parts[0] == "error" && parts.Length > 1) error = parts[1];
                    else if (parts[0] == "progress" && parts.Length == 4)
                    {
                        long done, total;
                        if (Int64.TryParse(parts[1], out done) && Int64.TryParse(parts[2], out total))
                        {
                            string message = parts[3];
                            BeginInvoke((Action)delegate { UpdateProgress(message, done, total); });
                        }
                    }
                }
                owned.WaitForExit();
                code = owned.ExitCode;
                if (code != 0 && error == null) error = errors.Result.Trim();
            });
        }
        catch (Exception exception) { error = exception.Message; }
        finally
        {
            if (worker != null) { worker.Dispose(); worker = null; }
            running = false;
        }
        if (code == 0)
        {
            DialogResult = DialogResult.OK;
            Close();
            return;
        }
        if (closeAfterPause) { DialogResult = DialogResult.Cancel; Close(); return; }
        progress.Style = ProgressBarStyle.Continuous;
        progress.Value = 0;
        status.Text = String.IsNullOrWhiteSpace(error) ? "Download stopped. You can resume it." : error;
        download.Text = "Resume download";
        download.Enabled = true;
        later.Text = "Use studio without AI";
        later.Enabled = true;
    }

    private void UpdateProgress(string message, long done, long total)
    {
        status.Text = message + (total > 0 ? " · " + (done * 100 / total) + "%" : "");
        progress.Style = total > 0 ? ProgressBarStyle.Continuous : ProgressBarStyle.Marquee;
        if (total > 0) progress.Value = (int)Math.Max(0, Math.Min(100, done * 100 / total));
    }
}
