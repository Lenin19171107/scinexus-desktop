using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Automation.Peers;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;

namespace OpenScienceSetup
{
    internal enum Page { Ready, Running, Busy, Done, Failed }

    internal enum Step { Prepare, Unpack, Write, Finish }

    // Everything the pages show. The window fills it in; the preview uses samples.
    internal sealed class Facts
    {
        public string Version = "";
        public string Previous = "";
        public long NeededBytes;
        public long FreeBytes = -1;
        public string Drive = "";
        public string Folder = "";
        public Problem Problem;
        public Step Step = Step.Prepare;
        public double Progress;
        public bool Checking = false;
        public bool Stuck = false;
        public bool Locked = false;
        public bool Launched = false;
        public bool Copied = false;

        public bool IsUpdate { get { return Previous.Length > 0; } }
    }

    internal sealed class View
    {
        public readonly Grid Root;
        public readonly Facts Facts;
        public bool Motion = true;

        private readonly Orbits orbits = new Orbits();
        private readonly Dictionary<Page, FrameworkElement> pages = new Dictionary<Page, FrameworkElement>();
        private Dictionary<string, string> words = Text.Chinese;

        public Page Current { get; private set; }

        public bool LicenseOpen { get { return Part<Grid>("LicensePage").Visibility == Visibility.Visible; } }

        public View(Facts facts)
        {
            Facts = facts;
            Application.Current.Resources.MergedDictionaries.Add((ResourceDictionary)Load("Theme.xaml"));
            Root = (Grid)Load("Window.xaml");
            Part<Grid>("OrbitHost").Children.Add(orbits);
            Part<Image>("BrandIcon").Source = Picture("icon.png");
            Part<Image>("CaptionIcon").Source = Part<Image>("BrandIcon").Source;
            FitWordmark();
            Part<RichTextBox>("LicenseText").Document = Notices.Build(ReadText("license.txt"));
            pages[Page.Ready] = Part<FrameworkElement>("ReadyPage");
            pages[Page.Running] = Part<FrameworkElement>("RunningPage");
            pages[Page.Busy] = Part<FrameworkElement>("BusyPage");
            pages[Page.Done] = Part<FrameworkElement>("DonePage");
            pages[Page.Failed] = Part<FrameworkElement>("FailedPage");
            AutomationProperties.SetLabeledBy(Part<TextBox>("DirectoryBox"), Part<TextBlock>("FolderLabel"));
            Part<TextBox>("DirectoryBox").TextChanged += delegate { ShortenFolder(); };
            Part<TextBox>("DirectoryBox").GotKeyboardFocus += delegate { ShortenFolder(); };
            Part<TextBox>("DirectoryBox").LostKeyboardFocus += delegate { ShortenFolder(); };
            Part<Border>("FieldFrame").SizeChanged += delegate { ShortenFolder(); };
        }

        public T Part<T>(string name) where T : class
        {
            var part = Root.FindName(name) as T;
            if (part == null) throw new InvalidOperationException("Missing setup element: " + name);
            return part;
        }

        public string Word(string key)
        {
            return words[key];
        }

        public string Word(string key, params object[] values)
        {
            return string.Format(CultureInfo.InvariantCulture, words[key], values);
        }

        public void SetLanguage(bool chinese)
        {
            words = chinese ? Text.Chinese : Text.English;
            foreach (KeyValuePair<string, string> word in words)
            {
                Root.Resources["T." + word.Key] = word.Value;
            }
            Root.Language = XmlLanguage.GetLanguage(chinese ? "zh-CN" : "en-US");
            Part<RadioButton>("ChineseChoice").IsChecked = chinese;
            Part<RadioButton>("EnglishChoice").IsChecked = !chinese;
            AutomationProperties.SetName(Part<Button>("MinimizeButton"), Word("Minimize"));
            AutomationProperties.SetName(Part<Button>("CloseButton"), Word("Close"));
            AutomationProperties.SetName(Part<Border>("LanguageSwitch"), Word("Language"));
            AutomationProperties.SetName(Part<RichTextBox>("LicenseText"), Word("License"));
            Refresh();
        }

        // Small text is sharper on whole pixels. The two names keep their true shapes.
        public void SetScale(double scale)
        {
            TextOptions.SetTextFormattingMode(Root, scale < 1.25 ? TextFormattingMode.Display : TextFormattingMode.Ideal);
            TextOptions.SetTextFormattingMode(Part<StackPanel>("Lockup"), TextFormattingMode.Ideal);
            Refresh();
        }

        public void Show(Page page)
        {
            Current = page;
            foreach (KeyValuePair<Page, FrameworkElement> entry in pages)
            {
                entry.Value.Visibility = entry.Key == page ? Visibility.Visible : Visibility.Collapsed;
            }
            Part<Button>("CloseButton").IsEnabled = page != Page.Busy;
            Part<Border>("LanguageSwitch").Visibility = page == Page.Busy ? Visibility.Collapsed : Visibility.Visible;
            orbits.Halted = page == Page.Failed;
            Refresh();
            Enter(pages[page]);
        }

        public void ShowLicense(bool open)
        {
            Part<Grid>("Main").Visibility = open ? Visibility.Collapsed : Visibility.Visible;
            Part<Grid>("LicensePage").Visibility = open ? Visibility.Visible : Visibility.Collapsed;
            Part<StackPanel>("CaptionName").Visibility = open ? Visibility.Visible : Visibility.Collapsed;
            Enter(open ? Part<FrameworkElement>("LicensePage") : pages[Current]);
        }

        // Writes the facts into the visible page.
        public void Refresh()
        {
            bool update = Facts.IsUpdate;
            Part<TextBlock>("Footer").Text = Word("Footer", Facts.Version);
            if (Current == Page.Ready)
            {
                bool wrong = Facts.Problem != null;
                FitTagline();
                TextBlock note = Part<TextBlock>("FolderNote");
                Say(note, wrong ? Word(Facts.Problem.Key, Facts.Problem.Values) : ReadyNote());
                note.Foreground = Paint(wrong ? "Danger" : "Muted");
                Part<Border>("FieldFrame").BorderBrush = Paint(wrong ? "Danger" : Part<TextBox>("DirectoryBox").IsKeyboardFocused ? "Accent" : "Outline");
                Part<Button>("InstallButton").IsEnabled = !Facts.Checking;
                Part<Button>("InstallButton").Content = Facts.Checking ? Word("Checking")
                    : !update ? Word("Install")
                    : Facts.Previous == Facts.Version ? Word("Reinstall") : Word("Update", Facts.Version);
                Part<TextBlock>("ConsentNote").Text = Word(update ? "ConsentUpdate" : "Consent");
                ShortenFolder();
            }
            if (Current == Page.Running)
            {
                TextBlock note = Part<TextBlock>("RunningNote");
                Say(note, Word(Facts.Stuck ? "RunningStuck" : "RunningTray"));
                note.Foreground = Paint(Facts.Stuck ? "Danger" : "Muted");
                Part<Button>("CloseAppButton").IsEnabled = !Facts.Checking;
            }
            if (Current == Page.Busy)
            {
                Part<TextBlock>("BusyTitle").Text = Word(update ? "BusyUpdate" : "BusyInstall");
                Say(Part<TextBlock>("BusyStep"), Word("Step" + Facts.Step));
                Say(Part<TextBlock>("BusyNote"), Word(Facts.Locked ? "BusyLocked" : "BusyNote"));
                Part<TextBlock>("BusyPercent").Text = Math.Floor(Facts.Progress * 100).ToString(CultureInfo.InvariantCulture) + "%";
                TextBlock folder = Part<TextBlock>("BusyFolder");
                double room = Part<FrameworkElement>("BusyPage").ActualWidth;
                folder.Text = Word("BusyFolder", Paths.Shorten(Facts.Folder, room - Measure(Word("BusyFolder", ""), folder), folder));
            }
            if (Current == Page.Done)
            {
                Part<TextBlock>("DoneTitle").Text = Word(update ? "DoneUpdate" : "DoneInstall");
                Say(Part<TextBlock>("DoneBody"), Word(Facts.Launched ? "DoneOpening" : "DoneReady"));
                Part<Button>("DoneButton").Content = Word(Facts.Launched ? "DoneClose" : "DoneOpen");
            }
            if (Current == Page.Failed)
            {
                Part<Button>("CopyDetailButton").Content = Word(Facts.Copied ? "Copied" : "CopyDetail");
            }
        }

        public void SetProgress(Step step, double progress)
        {
            bool stepChanged = step != Facts.Step;
            Facts.Step = step;
            Facts.Progress = Math.Max(Facts.Progress, Math.Min(1, progress));
            if (stepChanged || Current == Page.Busy) Refresh();
            Glide(Part<ProgressBar>("BusyBar"), RangeBase.ValueProperty, Facts.Progress);
            Glide(orbits, Orbits.ProgressProperty, Facts.Progress);
        }

        private string ReadyNote()
        {
            if (Facts.IsUpdate)
            {
                int order = Paths.CompareVersions(Facts.Previous, Facts.Version);
                if (order == 0) return Word("KeepSame");
                return order < 0 ? Word("KeepOlder", Facts.Previous) : Word("KeepNewer", Facts.Previous, Facts.Version);
            }
            string needed = Paths.Size(Facts.NeededBytes, true);
            if (Facts.FreeBytes < 0) return "";
            return Word(Facts.Drive.Length == 1 ? "Space" : "SpaceShare", needed, Facts.Drive, Paths.Size(Facts.FreeBytes, false));
        }

        // Keep the short wordmark prominent without stretching it across the column.
        private void FitWordmark()
        {
            TextBlock name = Part<TextBlock>("Wordmark");
            double room = ColumnWidth - name.Margin.Left - name.Margin.Right;
            name.FontSize = Math.Min(44, Math.Floor(name.FontSize * room / Measure("SciNexus", name) * 10) / 10);
        }

        // One line in both languages: letters are wider when they snap to whole pixels.
        private void FitTagline()
        {
            TextBlock tagline = Part<TextBlock>("Tagline");
            tagline.FontSize = 15;
            while (tagline.FontSize > 13 && Measure(Word("Tagline"), tagline) > ColumnWidth) tagline.FontSize -= 0.5;
        }

        private double ColumnWidth
        {
            get
            {
                Thickness column = Part<Grid>("Column").Margin;
                return Root.Width - column.Left - column.Right;
            }
        }

        // Shows the drive and the last folders while the path is not being edited.
        private void ShortenFolder()
        {
            TextBox box = Part<TextBox>("DirectoryBox");
            TextBlock shortened = Part<TextBlock>("DirectoryShort");
            bool editing = box.IsKeyboardFocused;
            double room = box.ActualWidth - shortened.Margin.Left - shortened.Margin.Right;
            shortened.Text = room > 0 ? Paths.Shorten(box.Text, room, shortened) : box.Text;
            shortened.Visibility = editing ? Visibility.Collapsed : Visibility.Visible;
            box.Foreground = editing ? Paint("Ink") : Brushes.Transparent;
            if (Facts.Problem == null) Part<Border>("FieldFrame").BorderBrush = Paint(editing ? "Accent" : "Outline");
        }

        // Changes a message and lets screen readers read it out.
        private static void Say(TextBlock message, string text)
        {
            if (message.Text == text) return;
            message.Text = text;
            AutomationPeer peer = UIElementAutomationPeer.FromElement(message);
            if (peer != null) peer.RaiseAutomationEvent(AutomationEvents.LiveRegionChanged);
        }

        private void Enter(FrameworkElement page)
        {
            if (!Motion || !SystemParameters.ClientAreaAnimation) return;
            var slide = new TranslateTransform(0, 10);
            page.RenderTransform = slide;
            var ease = new KeySpline(0, 0, 0, 1);
            var move = new DoubleAnimationUsingKeyFrames();
            move.KeyFrames.Add(new SplineDoubleKeyFrame(0, KeyTime.FromTimeSpan(TimeSpan.FromMilliseconds(250)), ease));
            page.BeginAnimation(UIElement.OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(167)));
            slide.BeginAnimation(TranslateTransform.YProperty, move);
        }

        private void Glide(UIElement target, DependencyProperty property, double value)
        {
            if (!Motion || !SystemParameters.ClientAreaAnimation)
            {
                target.BeginAnimation(property, null);
                target.SetValue(property, value);
                return;
            }
            var animation = new DoubleAnimation(value, TimeSpan.FromMilliseconds(500));
            animation.EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut };
            target.BeginAnimation(property, animation);
        }

        private static Brush Paint(string key)
        {
            return (Brush)Application.Current.FindResource(key);
        }

        internal static double Measure(string text, TextBlock like)
        {
            var face = new Typeface(like.FontFamily, like.FontStyle, like.FontWeight, like.FontStretch);
            double scale = VisualTreeHelper.GetDpi(like).PixelsPerDip;
            var line = new FormattedText(text, CultureInfo.InvariantCulture, FlowDirection.LeftToRight, face, like.FontSize, Brushes.White, null, TextOptions.GetTextFormattingMode(like), scale);
            return line.WidthIncludingTrailingWhitespace;
        }

        private static object Load(string name)
        {
            using (Stream stream = Open(name)) return XamlReader.Load(stream);
        }

        private static string ReadText(string name)
        {
            using (var reader = new StreamReader(Open(name))) return reader.ReadToEnd();
        }

        internal static BitmapSource Picture(string name)
        {
            using (Stream stream = Open(name))
            {
                BitmapSource picture = BitmapFrame.Create(stream, BitmapCreateOptions.None, BitmapCacheOption.OnLoad);
                picture.Freeze();
                return picture;
            }
        }

        private static Stream Open(string name)
        {
            Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
            if (stream == null) throw new InvalidOperationException("Missing setup resource: " + name);
            return stream;
        }
    }
}
