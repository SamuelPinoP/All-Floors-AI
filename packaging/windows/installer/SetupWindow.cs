using System;
using System.Diagnostics;
using System.Drawing;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

// One window that needs no answer: it installs, makes the icons, opens the studio and goes away.
internal sealed class SetupWindow : StudioDialog
{
    private readonly InstallTarget target;
    private readonly bool agreed; // The person already pressed Update in the studio.
    private readonly DialogButton options, browse;
    private readonly TextBox folder = new TextBox();
    private InstallEngine engine;
    private bool closeWhenStopped, chooseWhenStopped;
    internal bool Installed { get; private set; }

    internal SetupWindow(InstallTarget target, bool agreed) : base("All Floors AI Setup")
    {
        this.target = target;
        this.agreed = agreed;
        browse = AddButton("Browse", false, delegate { Browse(); });
        browse.SetBounds(Px(454), Px(204), Px(114), Px(34));
        options = AddButton("Options", false, delegate { ChooseFolder(); });
        options.Link = true;
        options.ForeColor = Quiet;
        options.SetBounds(Px(18), Height - Px(56), Px(84), Px(34));
        folder.AccessibleName = "Installation folder";
        folder.BorderStyle = BorderStyle.FixedSingle;
        folder.BackColor = Color.FromArgb(36, 38, 41);
        folder.ForeColor = Bright;
        folder.Visible = false;
        folder.SetBounds(Px(32), Px(208), Px(410), Px(28));
        Controls.Add(folder);
        Shown += delegate { if (!OnlyPictures) Begin(); };
        FormClosing += delegate(object sender, FormClosingEventArgs e)
        {
            // Closing the window stops the installation. The studio that was there stays as it was.
            if (engine == null) return;
            e.Cancel = true;
            closeWhenStopped = true;
            engine.Stop();
        };
    }

    protected override void Present(string title, string text, string mainText, Action onMain, string secondText, Action onSecond)
    {
        folder.Visible = browse.Visible = options.Visible = false;
        base.Present(title, text, mainText, onMain, secondText, onSecond);
    }

    private void Begin()
    {
        if (!agreed && RunningStudio.IsOpen(target.Folder)) PresentRunning();
        else Install(agreed);
    }

    private void PresentRunning()
    {
        Present("All Floors AI is open", "Setup closes it, updates it and opens it again. Your saved worlds stay as they are.",
            "Close and update", delegate { Install(true); }, "Not now", delegate { Close(); });
    }

    private void PresentInstalling()
    {
        bool update = target.HasStudio;
        PresentWork(update ? "Updating All Floors AI" : "Installing All Floors AI", update
            ? "Your worlds stay as they are. The studio opens when it's ready."
            : "The studio opens when it's ready. There's nothing else to do.");
        options.Visible = !update;
    }

    private async void Install(bool closeStudio)
    {
        PresentInstalling();
        engine = new InstallEngine(target);
        Exception problem = null;
        Exception shortcuts = null;
        try
        {
            await Task.Run(delegate
            {
                if (closeStudio) RunningStudio.Close(target.Folder);
                engine.Run(Report);
                shortcuts = target.CreateShortcuts();
                target.Register();
            });
        }
        catch (Exception error) { problem = error; }
        engine = null;
        if (problem == null) Installed = true;
        if (closeWhenStopped) { Close(); return; }
        if (chooseWhenStopped && problem is InstallStopped) { PresentFolder(); return; }
        chooseWhenStopped = false;
        if (problem != null) { PresentProblem(problem.Message); return; }
        if (shortcuts != null) { PresentNoIcon(); return; }
        await OpenStudio();
    }

    private void PresentProblem(string message)
    {
        // A failed update left the version that was there, so it can still be opened.
        if (target.HasStudio)
            Present("The update didn't finish", message + " The version you had still works.",
                "Try again", delegate { Begin(); }, "Open the studio", async delegate { await OpenStudio(); });
        else Present("Setup couldn't finish", message, "Try again", delegate { Begin(); }, "Close", delegate { Close(); });
    }

    private void PresentNoIcon()
    {
        Present("All Floors AI is installed", "Windows blocked the icon on your desktop or in the Start menu. You can pin the studio to the taskbar while it's open.",
            "Open the studio", async delegate { await OpenStudio(); }, null, null);
    }

    // Setup leaves once the studio's own window is there, so the screen is never empty in between.
    private async Task OpenStudio()
    {
        try
        {
            Report(1);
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
        catch (Exception error)
        {
            Present("The studio didn't open", error.Message, "Try again", async delegate { await OpenStudio(); }, "Close", delegate { Close(); });
        }
    }

    private void ChooseFolder()
    {
        if (engine == null) { PresentFolder(); return; }
        chooseWhenStopped = true;
        options.Visible = false;
        engine.Stop();
    }

    private void PresentFolder()
    {
        chooseWhenStopped = false;
        Present("Choose a folder", "If you add local AI later, it needs about 10 GB here.",
            "Install", delegate { InstallInFolder(); }, null, null);
        folder.Text = target.Folder;
        folder.Visible = browse.Visible = true;
        folder.Select();
    }

    private void InstallInFolder()
    {
        try { target.Folder = InstallTarget.Resolve(folder.Text); }
        catch (Exception error) { Explain(error.Message); return; }
        Begin();
    }

    private void Browse()
    {
        using (FolderBrowserDialog dialog = new FolderBrowserDialog())
        {
            dialog.Description = "Choose a folder for All Floors AI";
            if (dialog.ShowDialog(this) != DialogResult.OK) return;
            try { folder.Text = InstallTarget.Resolve(dialog.SelectedPath); }
            catch (Exception error) { Explain(error.Message); }
        }
    }

    internal static void SavePictures(InstallTarget target, string directory)
    {
        using (SetupWindow window = new SetupWindow(target, false))
        {
            window.PreparePictures();
            window.PresentInstalling();
            window.SavePicture(directory, "setup-installing");
            window.PresentRunning();
            window.SavePicture(directory, "setup-running");
            window.PresentFolder();
            window.SavePicture(directory, "setup-folder");
            window.PresentNoIcon();
            window.SavePicture(directory, "setup-no-icon");
            window.PresentProblem("Another program is using the studio's files. Close it and try again.");
            window.SavePicture(directory, "setup-problem");
        }
    }
}
