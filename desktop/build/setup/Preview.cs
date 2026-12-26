using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace OpenScienceSetup
{
    // Renders every setup page to PNG files. It never opens a window or installs anything.
    internal static class Preview
    {
        [STAThread]
        private static int Main(string[] arguments)
        {
            if (arguments.Length < 2)
            {
                Console.Error.WriteLine("Usage: preview <output folder> <version> [scale]");
                return 2;
            }
            string output = Directory.CreateDirectory(arguments[0]).FullName;
            string version = arguments[1];
            double scale = arguments.Length > 2 ? double.Parse(arguments[2], CultureInfo.InvariantCulture) : 1.5;
            var application = new Application();
            application.ShutdownMode = ShutdownMode.OnExplicitShutdown;
            foreach (bool chinese in new[] { true, false })
            {
                foreach (KeyValuePair<string, Action<View>> sample in Samples(version))
                {
                    application.Resources.MergedDictionaries.Clear();
                    var view = new View(Sample(version));
                    VisualTreeHelper.SetRootDpi(view.Root, new DpiScale(scale, scale));
                    view.Motion = false;
                    view.SetScale(scale);
                    view.SetLanguage(chinese);
                    Arrange(view);
                    sample.Value(view);
                    Arrange(view);
                    view.Refresh();
                    Arrange(view);
                    string file = Path.Combine(output, sample.Key + (chinese ? "-zh" : "-en") + ".png");
                    Save(view, scale, file);
                    Console.WriteLine(file);
                }
            }
            return 0;
        }

        private static Facts Sample(string version)
        {
            return new Facts { Version = version, NeededBytes = 600389120, FreeBytes = 92771293593, Folder = "D:\\Research\\Apps\\SciNexus" };
        }

        private static IEnumerable<KeyValuePair<string, Action<View>>> Samples(string version)
        {
            yield return Named("ready", delegate(View view) { Ready(view, "C:\\Users\\Alex\\AppData\\Local\\Programs\\SciNexus"); });
            yield return Named("update", delegate(View view)
            {
                view.Facts.Previous = "0.3.0";
                Ready(view, "D:\\Apps\\OpenScience Enhanced");
            });
            yield return Named("problem", delegate(View view)
            {
                view.Facts.Problem = new Problem("ErrorSpace", "D", "580 MB", "214 MB");
                Ready(view, "D:\\Apps\\SciNexus");
            });
            yield return Named("license", delegate(View view)
            {
                Ready(view, "D:\\Apps\\SciNexus");
                view.ShowLicense(true);
            });
            yield return Named("running", delegate(View view) { view.Show(Page.Running); });
            yield return Named("stuck", delegate(View view)
            {
                view.Facts.Stuck = true;
                view.Show(Page.Running);
            });
            yield return Named("busy", delegate(View view)
            {
                view.Show(Page.Busy);
                view.SetProgress(Step.Unpack, 0.38);
            });
            yield return Named("done", delegate(View view)
            {
                view.Facts.Launched = true;
                view.SetProgress(Step.Finish, 1);
                view.Show(Page.Done);
            });
            yield return Named("finished", delegate(View view)
            {
                view.SetProgress(Step.Finish, 1);
                view.Show(Page.Done);
            });
            yield return Named("failed", delegate(View view)
            {
                view.SetProgress(Step.Write, 0.64);
                view.Show(Page.Failed);
            });
        }

        private static KeyValuePair<string, Action<View>> Named(string name, Action<View> prepare)
        {
            return new KeyValuePair<string, Action<View>>(name, prepare);
        }

        private static void Ready(View view, string folder)
        {
            view.Facts.Drive = Paths.DriveOf(folder);
            view.Part<System.Windows.Controls.TextBox>("DirectoryBox").Text = folder;
            view.Show(Page.Ready);
        }

        private static void Arrange(View view)
        {
            var size = new Size(view.Root.Width, view.Root.Height);
            view.Root.Measure(size);
            view.Root.Arrange(new Rect(size));
            view.Root.UpdateLayout();
        }

        private static void Save(View view, double scale, string file)
        {
            var bitmap = new RenderTargetBitmap(
                (int)Math.Round(view.Root.Width * scale), (int)Math.Round(view.Root.Height * scale), 96 * scale, 96 * scale, PixelFormats.Pbgra32);
            bitmap.Render(view.Root);
            var encoder = new PngBitmapEncoder();
            encoder.Frames.Add(BitmapFrame.Create(bitmap));
            using (FileStream stream = File.Create(file)) encoder.Save(stream);
        }
    }
}
