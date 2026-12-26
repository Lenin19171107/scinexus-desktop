using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;

namespace OpenScienceSetup
{
    // The installer and this window talk through small UTF-16 files in the installer's
    // temporary folder. installer-OpenScience.nsh holds the other side.
    internal sealed class Exchange
    {
        public readonly string Version;
        public readonly string Previous;
        public readonly string Folder;
        public readonly string Leaf;
        public readonly string Installer;
        public readonly string App;
        public readonly long Size;
        public readonly int Process;
        public readonly string LegacyFolder;
        public readonly string LegacyApp;

        private readonly string home;

        public Exchange(string home)
        {
            this.home = home;
            Dictionary<string, string> setup = Read("setup.ini");
            Version = setup["version"];
            Folder = setup["folder"];
            Leaf = setup["leaf"];
            Installer = setup["installer"];
            App = setup["app"];
            Size = long.Parse(setup["size"], CultureInfo.InvariantCulture) * 1024;
            Process = int.Parse(setup["process"], CultureInfo.InvariantCulture);
            LegacyFolder = setup.ContainsKey("legacy") ? setup["legacy"] : "";
            LegacyApp = setup.ContainsKey("legacyapp") ? setup["legacyapp"] : "";
            // A registry entry whose app is gone does not count as an installed version.
            bool installed = File.Exists(Path.Combine(Folder, App));
            if (!installed && LegacyFolder.Length > 0 && LegacyApp.Length > 0 && Paths.SamePath(Folder, LegacyFolder))
            {
                installed = File.Exists(Path.Combine(Folder, LegacyApp));
            }
            Previous = installed ? setup["previous"] : "";
        }

        // Exists from the moment the installer starts unpacking.
        public string UnpackFolder
        {
            get { return Path.Combine(home, "7z-out"); }
        }

        public void Ready()
        {
            Write("window.ready", "");
        }

        public void Choose(string folder, bool chinese)
        {
            Write("choice.ini", "[choice]\r\nfolder=" + folder + "\r\nlanguage=" + (chinese ? "2052" : "1033") + "\r\n");
        }

        // Whether the app was started, or null while the installer is still working.
        public bool? Launched()
        {
            if (!File.Exists(Path.Combine(home, "result.ini"))) return null;
            return Read("result.ini")["launched"] == "1";
        }

        // The other side polls for these files, so each one appears complete.
        private void Write(string name, string text)
        {
            string file = Path.Combine(home, name);
            File.WriteAllText(file + ".part", text, Encoding.Unicode);
            File.Move(file + ".part", file);
        }

        private Dictionary<string, string> Read(string name)
        {
            var values = new Dictionary<string, string>();
            foreach (string line in File.ReadAllLines(Path.Combine(home, name), Encoding.Unicode))
            {
                int equals = line.IndexOf('=');
                if (equals > 0) values[line.Substring(0, equals)] = line.Substring(equals + 1);
            }
            return values;
        }
    }

    // Turns the bytes the installer has written into one share that only grows.
    internal sealed class Meter
    {
        // Share of the whole at the end of each step. Unpacking is slow, copying is fast.
        private static readonly double[] Ends = { 0.08, 0.76, 0.95, 1 };

        // Steps that write nothing still move a little, so the window never looks stuck.
        private const double DriftPerSecond = 0.003;

        private readonly IntPtr installer;
        private readonly string unpackFolder;
        private readonly long package;
        private readonly long size;
        private readonly Stopwatch clock = Stopwatch.StartNew();
        private long start;
        private double seconds;

        public Step Step { get; private set; }

        public double Share { get; private set; }

        public Meter(IntPtr installer, string unpackFolder, long package, long size)
        {
            this.installer = installer;
            this.unpackFolder = unpackFolder;
            this.package = package;
            this.size = size;
            start = Native.WrittenBytes(installer);
        }

        public void Update()
        {
            long written = Native.WrittenBytes(installer) - start;
            if (Step == Step.Prepare && Directory.Exists(unpackFolder)) written = Enter(Step.Unpack, 0);
            // A copy can be a few bytes short of the declared size.
            long whole = size - size / 200;
            if (Step == Step.Unpack && written >= whole) written = Enter(Step.Write, written - size);
            if (Step == Step.Write && written >= whole) written = Enter(Step.Finish, written - size);

            double from = Step == Step.Prepare ? 0 : Ends[(int)Step - 1];
            double end = Ends[(int)Step];
            double done = Math.Max(0, Math.Min(1, (double)written / (Step == Step.Prepare || Step == Step.Finish ? package : size)));
            double drift = (clock.Elapsed.TotalSeconds - seconds) * DriftPerSecond;
            seconds = clock.Elapsed.TotalSeconds;
            Share = Math.Min(Math.Max(Share, end - 0.01), Math.Max(Share + drift, from + (end - from) * done));
        }

        // Counts from zero again, plus the bytes that already belong to the new step.
        private long Enter(Step step, long carried)
        {
            start = Native.WrittenBytes(installer) - carried;
            Step = step;
            return carried;
        }
    }

    // What setup needs from the disks.
    internal sealed class Needs
    {
        // Size of the installed app and of the installer file, in bytes.
        public long Installed;
        public long Package;
        public string Installer;

        // The installer unpacks here before it copies the files to the install folder.
        public string Temporary;

        // Folder of the version that is removed first, or "".
        public string Previous;

        // Checks space and write access without leaving anything behind.
        public Problem Check(string folder)
        {
            // The installer ends every program in both folders, which would include itself.
            if (Paths.IsInside(Installer, folder) || Paths.IsInside(Installer, Previous)) return new Problem("ErrorInstaller");
            string drive = Paths.DriveOf(folder);
            long free = Paths.Free(folder);
            if (free < 0) return drive.Length == 1 ? new Problem("ErrorDrive", drive) : new Problem("ErrorAccess");

            string temporaryDrive = Paths.DriveOf(Temporary);
            string previousDrive = Paths.DriveOf(Previous);
            long reclaimed = Previous.Length > 0 ? SizeOf(new DirectoryInfo(Previous)) : 0;
            // The package is unpacked first, and a copy of the installer is kept next to the user's settings.
            long unpacking = Installed + Package * 2;
            bool shared = drive == temporaryDrive;
            long wanted = Installed + (shared ? unpacking : 0) - (previousDrive == drive ? reclaimed : 0);
            if (free < wanted)
            {
                return new Problem(drive.Length == 1 ? "ErrorSpace" : "ErrorSpaceShare", drive, Paths.Size(wanted, true), Paths.Size(free, false));
            }
            if (!shared)
            {
                long temporaryFree = Paths.Free(Temporary);
                long temporaryWanted = unpacking - (previousDrive == temporaryDrive ? reclaimed : 0);
                if (temporaryFree >= 0 && temporaryFree < temporaryWanted)
                {
                    return new Problem("ErrorTemp", temporaryDrive, Paths.Size(temporaryWanted, true), Paths.Size(temporaryFree, false));
                }
            }
            return CanWrite(folder) ? null : new Problem("ErrorAccess");
        }

        private static long SizeOf(DirectoryInfo folder)
        {
            long total = 0;
            try
            {
                foreach (FileInfo file in folder.EnumerateFiles()) total += file.Length;
                foreach (DirectoryInfo child in folder.EnumerateDirectories()) total += SizeOf(child);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            return total;
        }

        private static bool CanWrite(string folder)
        {
            var created = new List<string>();
            try
            {
                string missing = folder;
                while (!Directory.Exists(missing))
                {
                    created.Add(missing);
                    missing = Path.GetDirectoryName(missing);
                    if (string.IsNullOrEmpty(missing)) return false;
                }
                Directory.CreateDirectory(folder);
                string probe = Path.Combine(folder, "." + Guid.NewGuid().ToString("N") + ".tmp");
                using (new FileStream(probe, FileMode.CreateNew, FileAccess.Write, FileShare.None, 1, FileOptions.DeleteOnClose)) { }
                return true;
            }
            catch (Exception error)
            {
                if (!(error is IOException || error is UnauthorizedAccessException || error is NotSupportedException || error is ArgumentException)) throw;
                return false;
            }
            finally
            {
                foreach (string directory in created)
                {
                    try { Directory.Delete(directory); }
                    catch (IOException) { }
                    catch (UnauthorizedAccessException) { }
                }
            }
        }
    }
}
