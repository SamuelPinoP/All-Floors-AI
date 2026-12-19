using System;
using System.ComponentModel;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

internal sealed class SetupWizard : Form
{
    private readonly TextBox folder = new TextBox();
    private readonly Button browse = new Button();
    private readonly Button install = new Button();
    private readonly Button close = new Button();
    private readonly CheckBox shortcut = new CheckBox();
    private readonly CheckBox launch = new CheckBox();
    private readonly ProgressBar progress = new ProgressBar();
    private readonly Label status = new Label();
    private readonly BackgroundWorker worker = new BackgroundWorker();
    private readonly string desktop;
    private readonly bool checkOnly;
    private string selectedFolder;
    private bool busy;
    private bool installed;
    internal bool CheckPassed { get; private set; }

    internal SetupWizard(string destination, string desktopDirectory, bool check)
    {
        desktop = desktopDirectory;
        checkOnly = check;
        Text = "All Floors AI Setup";
        Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location);
        Font = new Font("Segoe UI", 10);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(620, 410);
        MinimumSize = new Size(560, 380);
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        MinimizeBox = false;
        BackColor = Color.FromArgb(247, 248, 250);

        Panel banner = new Panel { Dock = DockStyle.Top, Height = 98, BackColor = Color.FromArgb(17, 38, 53) };
        PictureBox emblem = new PictureBox { Location = new Point(22, 19), Size = new Size(60, 60),
            SizeMode = PictureBoxSizeMode.StretchImage, Image = Icon.ToBitmap() };
        banner.Controls.Add(emblem);
        banner.Controls.Add(new Label { Text = "All Floors AI", Location = new Point(98, 16), AutoSize = true,
            Font = new Font("Segoe UI", 22, FontStyle.Bold), ForeColor = Color.White });
        banner.Controls.Add(new Label { Text = "Windows desktop setup", Location = new Point(100, 60),
            AutoSize = true, ForeColor = Color.FromArgb(240, 196, 126) });
        Controls.Add(banner);

        Label heading = new Label { Text = "Install All Floors AI", Location = new Point(24, 115),
            AutoSize = true, Font = new Font("Segoe UI", 16, FontStyle.Bold), ForeColor = Color.FromArgb(24, 42, 55) };
        Controls.Add(heading);
        status.Location = new Point(26, 151);
        status.Size = new Size(560, 43);
        status.Text = "Choose where to install the studio. Existing projects and models will be kept.";
        Controls.Add(status);
        Controls.Add(new Label { Text = "Installation folder", Location = new Point(26, 197), AutoSize = true });
        folder.Location = new Point(26, 224);
        folder.Size = new Size(458, 28);
        folder.TabIndex = 0;
        folder.Text = destination;
        Controls.Add(folder);
        browse.Text = "Browse...";
        browse.Location = new Point(497, 222);
        browse.Size = new Size(96, 31);
        browse.TabIndex = 1;
        browse.Click += Browse;
        Controls.Add(browse);
        shortcut.Text = "Create a desktop shortcut";
        shortcut.Location = new Point(26, 266);
        shortcut.AutoSize = true;
        shortcut.TabIndex = 2;
        shortcut.Checked = true;
        Controls.Add(shortcut);
        launch.Text = "Open the studio after setup (current version opens in your browser)";
        launch.Location = new Point(26, 294);
        launch.AutoSize = true;
        launch.TabIndex = 3;
        launch.Checked = false;
        Controls.Add(launch);
        progress.Location = new Point(26, 328);
        progress.Size = new Size(566, 8);
        progress.Style = ProgressBarStyle.Marquee;
        progress.Visible = false;
        Controls.Add(progress);

        install.Text = "Install";
        install.Location = new Point(477, 355);
        install.Size = new Size(116, 36);
        install.TabIndex = 4;
        install.Click += InstallClicked;
        Controls.Add(install);
        close.Text = "Cancel";
        close.Location = new Point(355, 355);
        close.Size = new Size(108, 36);
        close.TabIndex = 5;
        close.Click += delegate { Close(); };
        Controls.Add(close);
        AcceptButton = install;
        CancelButton = close;
        Shown += delegate { install.Select(); };
        worker.DoWork += delegate { Installer.Prepare(selectedFolder); };
        worker.RunWorkerCompleted += InstallCompleted;
        FormClosing += delegate(object sender, FormClosingEventArgs e) { if (busy) e.Cancel = true; };
        if (checkOnly)
        {
            Shown += delegate
            {
                BeginInvoke(new MethodInvoker(delegate
                {
                    CheckPassed = Visible && install.Enabled && install.Text == "Install" &&
                        shortcut.Checked && !String.IsNullOrWhiteSpace(folder.Text) && browse.Enabled;
                    Close();
                }));
            };
        }
    }

    private void Browse(object sender, EventArgs e)
    {
        using (FolderBrowserDialog dialog = new FolderBrowserDialog())
        {
            dialog.Description = "Choose the All Floors AI installation folder";
            if (Directory.Exists(folder.Text)) dialog.SelectedPath = folder.Text;
            if (dialog.ShowDialog(this) == DialogResult.OK) folder.Text = dialog.SelectedPath;
        }
    }

    private void InstallClicked(object sender, EventArgs e)
    {
        if (installed)
        {
            try
            {
                if (launch.Checked) Installer.Launch(selectedFolder);
                Close();
            }
            catch (Exception error) { MessageBox.Show(this, error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error); }
            return;
        }
        try
        {
            if (String.IsNullOrWhiteSpace(folder.Text)) throw new ArgumentException("Choose an installation folder.");
            selectedFolder = Path.GetFullPath(folder.Text);
        }
        catch (Exception error)
        {
            MessageBox.Show(this, error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }
        busy = true;
        folder.Enabled = browse.Enabled = shortcut.Enabled = launch.Enabled = install.Enabled = close.Enabled = false;
        status.Text = "Installing All Floors AI. Please keep this window open.";
        progress.Visible = true;
        worker.RunWorkerAsync();
    }

    private void InstallCompleted(object sender, RunWorkerCompletedEventArgs e)
    {
        busy = false;
        progress.Visible = false;
        Exception error = e.Error;
        if (error == null && shortcut.Checked)
        {
            try { Installer.CreateDesktopShortcut(selectedFolder, desktop); }
            catch (Exception shortcutError) { error = shortcutError; }
        }
        close.Enabled = true;
        if (error != null)
        {
            status.Text = "Setup could not finish. " + error.Message;
            folder.Enabled = browse.Enabled = shortcut.Enabled = launch.Enabled = install.Enabled = true;
            return;
        }
        installed = true;
        status.Text = "All Floors AI is ready. Select Finish to close setup.";
        install.Text = "Finish";
        install.Enabled = true;
        close.Text = "Close";
        close.Enabled = false;
        launch.Enabled = true;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) worker.Dispose();
        base.Dispose(disposing);
    }
}
