using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Shell;
using System.Windows.Threading;

namespace OpenScienceSetup
{
    internal static class Program
    {
        // Exit code 0 means the user finished or cancelled in this window. With any
        // other code the installer shows its own plain pages instead.
        [STAThread]
        private static int Main()
        {
            string home = AppDomain.CurrentDomain.BaseDirectory;
            if (!File.Exists(Path.Combine(home, "setup.ini"))) return 2;
            try
            {
                var application = new Application();
                application.DispatcherUnhandledException += delegate(object sender, DispatcherUnhandledExceptionEventArgs e)
                {
                    Report(home, e.Exception);
                    Environment.Exit(3);
                };
                application.Run(new SetupWindow(new Exchange(home)));
                return 0;
            }
            catch (Exception error)
            {
                Report(home, error);
                return 3;
            }
        }

        private static void Report(string home, Exception error)
        {
            try
            {
                File.WriteAllText(Path.Combine(home, "window.error"), error.ToString(), Encoding.Unicode);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    // One window from the first page to the last. The installer works in the background.
    internal sealed class SetupWindow : Window
    {
        private const int CaptionHeight = 36;

        private readonly Exchange exchange;
        private readonly Needs needs;
        private readonly View view;
        private readonly IntPtr installer;
        private readonly DispatcherTimer typing = new DispatcherTimer();
        private IntPtr handle;
        private bool chinese = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "zh";
        private bool working;
        private bool retry;
        private int turns;
        private int clickedAt;

        public SetupWindow(Exchange exchange)
        {
            this.exchange = exchange;
            installer = Native.OpenProcess(exchange.Process);
            if (installer == IntPtr.Zero) throw new InvalidOperationException("The installer is not running.");
            needs = new Needs
            {
                Installed = exchange.Size,
                Package = new FileInfo(exchange.Installer).Length,
                Installer = exchange.Installer,
                Temporary = Path.GetTempPath(),
                Previous = exchange.Previous.Length > 0 ? exchange.Folder : "",
            };
            view = new View(new Facts { Version = exchange.Version, Previous = exchange.Previous, NeededBytes = exchange.Size });

            Content = view.Root;
            Width = view.Root.Width;
            Height = view.Root.Height;
            Background = view.Root.Background;
            ResizeMode = ResizeMode.CanMinimize;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            TaskbarItemInfo = new TaskbarItemInfo();
            WindowChrome.SetWindowChrome(this, new WindowChrome
            {
                CaptionHeight = CaptionHeight,
                ResizeBorderThickness = new Thickness(0),
                GlassFrameThickness = new Thickness(0, 0, 0, 1),
                CornerRadius = new CornerRadius(0),
                UseAeroCaptionButtons = false,
            });
            foreach (string name in new[] { "LanguageSwitch", "MinimizeButton", "CloseButton" })
            {
                WindowChrome.SetIsHitTestVisibleInChrome(view.Part<FrameworkElement>(name), true);
            }

            On("InstallButton", delegate { Begin(false); });
            On("CloseAppButton", delegate { Begin(true); });
            On("RunningBackButton", delegate { Turn(Page.Ready); });
            On("BrowseButton", Browse);
            On("LicenseButton", delegate { TurnLicense(true); });
            On("LicenseBackButton", delegate { TurnLicense(false); });
            On("DoneButton", Leave);
            On("RetryButton", delegate { retry = true; Close(); });
            On("FailCloseButton", Close);
            On("CopyDetailButton", CopyDetail);
            On("MinimizeButton", delegate { WindowState = WindowState.Minimized; });
            On("CloseButton", Close);
            view.Part<RadioButton>("ChineseChoice").Checked += delegate { SetLanguage(true); };
            view.Part<RadioButton>("EnglishChoice").Checked += delegate { SetLanguage(false); };

            SetLanguage(chinese);
            FolderBox.Text = exchange.Folder;
            FolderBox.TextChanged += delegate
            {
                view.Facts.Problem = null;
                view.Facts.FreeBytes = -1;
                view.Refresh();
                typing.Stop();
                typing.Start();
            };
            typing.Interval = TimeSpan.FromMilliseconds(300);
            typing.Tick += delegate { MeasureFolder(); };
            view.Show(Page.Ready);
            // The constructor runs before Application.Run installs WPF's UI synchronization context.
            Dispatcher.BeginInvoke(DispatcherPriority.Loaded, new Action(MeasureFolder));
        }

        private TextBox FolderBox
        {
            get { return view.Part<TextBox>("DirectoryBox"); }
        }

        private void On(string button, Action action)
        {
            view.Part<Button>(button).Click += delegate { action(); };
        }

        protected override void OnSourceInitialized(EventArgs e)
        {
            base.OnSourceInitialized(e);
            handle = new WindowInteropHelper(this).Handle;
            Native.Dress(handle);
            Native.Cloak(handle, true);
            view.SetScale(VisualTreeHelper.GetDpi(this).DpiScaleX);
        }

        protected override void OnContentRendered(EventArgs e)
        {
            base.OnContentRendered(e);
            Turn(Page.Ready);
            Native.Cloak(handle, false);
            exchange.Ready();
            Activate();
        }

        protected override void OnDpiChanged(DpiScale oldDpi, DpiScale newDpi)
        {
            base.OnDpiChanged(oldDpi, newDpi);
            view.SetScale(newDpi.DpiScaleX);
        }

        protected override void OnClosing(CancelEventArgs e)
        {
            base.OnClosing(e);
            if (view.Current != Page.Busy) return;
            e.Cancel = true;
            view.Facts.Locked = true;
            view.Refresh();
        }

        // The installer looks for an open setup window first, so this one has to be gone before it starts again.
        protected override void OnClosed(EventArgs e)
        {
            base.OnClosed(e);
            if (retry) Start(exchange.Installer, "");
        }

        // The second click of a double click must not press a button on the page that has just appeared.
        protected override void OnPreviewMouseLeftButtonDown(MouseButtonEventArgs e)
        {
            base.OnPreviewMouseLeftButtonDown(e);
            if (e.ClickCount == 1) clickedAt = turns;
            else if (clickedAt != turns) e.Handled = true;
        }

        protected override void OnMouseLeftButtonDown(MouseButtonEventArgs e)
        {
            base.OnMouseLeftButtonDown(e);
            if (e.ButtonState == MouseButtonState.Pressed) DragMove();
        }

        // Neither must a key that is still held down.
        protected override void OnPreviewKeyDown(KeyEventArgs e)
        {
            base.OnPreviewKeyDown(e);
            if (e.IsRepeat && (e.Key == Key.Enter || e.Key == Key.Space) && !FolderBox.IsKeyboardFocused) e.Handled = true;
        }

        private void Turn(Page page)
        {
            turns++;
            if (page == Page.Ready) view.Facts.Stuck = false;
            view.Show(page);
            // Closing the app interrupts its tasks, so that page starts on the harmless choice.
            string first = page == Page.Ready ? "InstallButton" : page == Page.Running ? "RunningBackButton"
                : page == Page.Done ? "DoneButton" : page == Page.Failed ? "RetryButton" : "";
            if (first.Length > 0) view.Part<Button>(first).Focus();
        }

        private void TurnLicense(bool open)
        {
            turns++;
            view.ShowLicense(open);
            if (open) view.Part<RichTextBox>("LicenseText").Focus();
            else view.Part<Button>("LicenseButton").Focus();
        }

        private void SetLanguage(bool value)
        {
            chinese = value;
            view.SetLanguage(value);
            Title = view.Word("Window");
        }

        private void Browse()
        {
            string chosen = Native.PickFolder(handle, view.Word("PickFolder"), Paths.Nearest(FolderBox.Text));
            if (chosen == null) return;
            Problem problem;
            FolderBox.Text = Paths.Normalize(chosen, exchange.Leaf, exchange.LegacyFolder, out problem);
            view.Facts.Problem = problem;
            view.Refresh();
        }

        // Drives that sleep and network folders answer slowly, so this never blocks the window.
        private async void MeasureFolder()
        {
            typing.Stop();
            string typed = FolderBox.Text;
            Problem problem;
            string folder = Paths.Normalize(typed, exchange.Leaf, exchange.LegacyFolder, out problem);
            long free = problem == null ? await Task.Run(() => Paths.Free(folder)) : -1;
            if (typed != FolderBox.Text) return;
            view.Facts.Drive = Paths.DriveOf(folder);
            view.Facts.FreeBytes = free;
            view.Refresh();
        }

        private async void Begin(bool mayStopApp)
        {
            if (working) return;
            working = true;
            Problem problem;
            string folder = Paths.Normalize(FolderBox.Text, exchange.Leaf, exchange.LegacyFolder, out problem);
            bool running = false;
            if (problem == null)
            {
                FolderBox.Text = folder;
                string[] folders = { folder, needs.Previous };
                Task checks = Task.Run(delegate
                {
                    problem = needs.Check(folder);
                    if (problem == null) running = mayStopApp ? !Native.Stop(folders) : Native.Running(folders).Count > 0;
                });
                await Task.WhenAny(checks, Task.Delay(250));
                if (!checks.IsCompleted) ShowChecking(true);
                await checks;
                ShowChecking(false);
            }
            working = false;
            if (problem != null) ShowProblem(problem);
            else if (running) ShowRunning(mayStopApp);
            else Install(folder);
        }

        private void ShowChecking(bool checking)
        {
            view.Facts.Checking = checking;
            view.Refresh();
        }

        private void ShowProblem(Problem problem)
        {
            view.Facts.Problem = problem;
            if (view.Current == Page.Ready) view.Refresh();
            else Turn(Page.Ready);
            FolderBox.Focus();
            FolderBox.SelectAll();
        }

        private void ShowRunning(bool stuck)
        {
            view.Facts.Stuck = stuck;
            if (view.Current == Page.Running) view.Refresh();
            else Turn(Page.Running);
        }

        private async void Install(string folder)
        {
            view.Facts.Folder = folder;
            var meter = new Meter(installer, exchange.UnpackFolder, needs.Package, exchange.Size);
            exchange.Choose(folder, chinese);
            Turn(Page.Busy);
            TaskbarItemInfo.ProgressState = TaskbarItemProgressState.Normal;
            while (true)
            {
                await Task.Delay(200);
                // Read in this order: the result is written just before the installer ends.
                bool ended = Native.HasExited(installer);
                bool? launched = exchange.Launched();
                if (launched.HasValue)
                {
                    Finish(folder, launched.Value);
                    return;
                }
                if (ended)
                {
                    TaskbarItemInfo.ProgressState = TaskbarItemProgressState.Error;
                    Turn(Page.Failed);
                    return;
                }
                meter.Update();
                view.SetProgress(meter.Step, meter.Share);
                TaskbarItemInfo.ProgressValue = meter.Share;
                if (meter.Step == Step.Finish) Native.ShareForeground();
            }
        }

        // Closes by itself as soon as the app is on screen.
        private async void Finish(string folder, bool launched)
        {
            view.SetProgress(Step.Finish, 1);
            TaskbarItemInfo.ProgressValue = 1;
            view.Facts.Launched = launched;
            var clock = Stopwatch.StartNew();
            await Task.Delay(500);
            Turn(Page.Done);
            TaskbarItemInfo.ProgressState = TaskbarItemProgressState.None;
            while (view.Facts.Launched)
            {
                Native.ShareForeground();
                if (await Task.Run(() => Native.ShowsWindow(folder)))
                {
                    await Task.Delay(1200);
                    Close();
                    return;
                }
                await Task.Delay(250);
                if (clock.Elapsed.TotalSeconds > 30)
                {
                    view.Facts.Launched = false;
                    view.Refresh();
                }
            }
        }

        // Explorer opens the app as the signed-in user, even when setup runs as administrator.
        private void Leave()
        {
            if (!view.Facts.Launched)
            {
                Native.ShareForeground();
                Start("explorer.exe", "\"" + Path.Combine(view.Facts.Folder, exchange.App) + "\"");
            }
            Close();
        }

        private static void Start(string file, string arguments)
        {
            try
            {
                Process.Start(new ProcessStartInfo(file, arguments) { UseShellExecute = true });
            }
            catch (Win32Exception) { }
            catch (FileNotFoundException) { }
        }

        private void CopyDetail()
        {
            try
            {
                Clipboard.SetText(Details());
                view.Facts.Copied = true;
                view.Refresh();
            }
            catch (ExternalException) { } // Another program is holding the clipboard.
        }

        private string Details()
        {
            int code = Native.ExitCode(installer);
            string reason = code == 2 ? " (the old version could not be removed)" : code == 4 ? " (files are missing after copying)" : "";
            string folder = view.Facts.Folder;
            string temporary = needs.Temporary;
            var text = new StringBuilder();
            text.AppendLine("SciNexus " + exchange.Version + " setup");
            text.AppendLine("Replacing: " + (exchange.Previous.Length > 0 ? exchange.Previous : "nothing"));
            text.AppendLine("Stopped at: " + view.Facts.Step + ", " + Math.Floor(view.Facts.Progress * 100).ToString(CultureInfo.InvariantCulture) + "%");
            text.AppendLine("Exit code: " + code.ToString(CultureInfo.InvariantCulture) + reason);
            text.AppendLine("Folder: " + folder + ", " + Paths.Size(Paths.Free(folder), false) + " free");
            text.AppendLine("Temporary folder: " + temporary + ", " + Paths.Size(Paths.Free(temporary), false) + " free");
            text.AppendLine("Windows: " + Environment.OSVersion.Version + ", .NET " + Environment.Version);
            text.AppendLine("Time: " + DateTimeOffset.Now.ToString("yyyy-MM-dd HH:mm:ss zzz", CultureInfo.InvariantCulture));
            string user = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            return user.Length == 0 ? text.ToString() : Regex.Replace(text.ToString(), Regex.Escape(user), "%USERPROFILE%", RegexOptions.IgnoreCase);
        }
    }
}
