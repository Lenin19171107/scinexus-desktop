using System;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Controls;

namespace OpenScienceSetup
{
    // What is wrong with a folder: a Text key plus the values it needs.
    internal sealed class Problem
    {
        public readonly string Key;
        public readonly object[] Values;

        public Problem(string key, params object[] values)
        {
            Key = key;
            Values = values;
        }
    }

    internal static class Paths
    {
        // The longest packaged file is 80 characters below the install folder; stay within MAX_PATH.
        private const int LongestFolder = 160;

        // Returns the full install folder, always ending in the product's own directory
        // so that a later uninstall never removes unrelated files.
        public static string Normalize(string input, string leaf, string legacyFolder, out Problem problem)
        {
            problem = null;
            string path = (input ?? "").Trim().Trim('"', '\'').Trim();
            if (path.Length == 0)
            {
                problem = new Problem("ErrorEmpty");
                return "";
            }
            path = Environment.ExpandEnvironmentVariables(path).Replace('/', '\\');
            bool drive = path.Length >= 3 && char.IsLetter(path[0]) && path[1] == ':' && path[2] == '\\';
            bool share = path.StartsWith("\\\\", StringComparison.Ordinal) && path.Length > 2 && path[2] != '?' && path[2] != '.';
            if (path.Length == 2 && char.IsLetter(path[0]) && path[1] == ':')
            {
                path += "\\";
                drive = true;
            }
            if (!drive && !share)
            {
                problem = new Problem("ErrorRelative");
                return path;
            }
            string tail = drive ? path.Substring(2) : path;
            if (tail.IndexOfAny(new[] { '<', '>', '"', '|', '?', '*', ':' }) >= 0 || HasControl(path))
            {
                problem = new Problem("ErrorCharacter");
                return path;
            }
            try
            {
                path = Path.GetFullPath(path);
            }
            catch (Exception error)
            {
                if (!(error is ArgumentException || error is NotSupportedException || error is PathTooLongException || error is System.Security.SecurityException)) throw;
                problem = new Problem(error is PathTooLongException ? "ErrorLong" : "ErrorCharacter");
                return path;
            }
            path = path.TrimEnd('\\');
            if (!string.IsNullOrEmpty(legacyFolder) && SamePath(path, legacyFolder)) return path;
            string last = path.Substring(path.LastIndexOf('\\') + 1);
            if (!string.Equals(last, leaf, StringComparison.OrdinalIgnoreCase)) path += "\\" + leaf;
            if (path.Length > LongestFolder) problem = new Problem("ErrorLong");
            return path;
        }

        public static bool SamePath(string first, string second)
        {
            if (string.IsNullOrEmpty(first) || string.IsNullOrEmpty(second)) return false;
            try
            {
                string left = Path.GetFullPath(first.Replace('/', '\\')).TrimEnd('\\');
                string right = Path.GetFullPath(second.Replace('/', '\\')).TrimEnd('\\');
                return string.Equals(left, right, StringComparison.OrdinalIgnoreCase);
            }
            catch (Exception error)
            {
                if (!(error is ArgumentException || error is NotSupportedException || error is PathTooLongException || error is System.Security.SecurityException)) throw;
                return false;
            }
        }

        public static string DriveOf(string path)
        {
            return path.Length > 1 && path[1] == ':' ? path.Substring(0, 1).ToUpperInvariant() : "";
        }

        // Bytes available to the current user, or -1 when the location can't be read.
        public static long Free(string path)
        {
            string existing = Nearest(path);
            if (existing.Length == 0) return -1;
            ulong available, total, free;
            if (!GetDiskFreeSpaceEx(existing.EndsWith("\\", StringComparison.Ordinal) ? existing : existing + "\\", out available, out total, out free)) return -1;
            return available > long.MaxValue ? long.MaxValue : (long)available;
        }

        // The deepest folder of the path that exists, or "".
        public static string Nearest(string path)
        {
            string existing = path;
            while (!string.IsNullOrEmpty(existing) && !Directory.Exists(existing)) existing = Path.GetDirectoryName(existing);
            return existing ?? "";
        }

        public static bool IsInside(string file, string folder)
        {
            return folder.Length > 0 && file.StartsWith(folder + "\\", StringComparison.OrdinalIgnoreCase);
        }

        public static int CompareVersions(string first, string second)
        {
            int[] leftCore;
            int[] rightCore;
            string[] leftPre;
            string[] rightPre;
            if (!TryVersionParts(first, out leftCore, out leftPre) ||
                !TryVersionParts(second, out rightCore, out rightPre))
            {
                return string.CompareOrdinal(first, second);
            }
            int length = Math.Max(leftCore.Length, rightCore.Length);
            for (int index = 0; index < length; index++)
            {
                int left = index < leftCore.Length ? leftCore[index] : 0;
                int right = index < rightCore.Length ? rightCore[index] : 0;
                if (left != right) return left < right ? -1 : 1;
            }
            if (leftPre.Length == 0 || rightPre.Length == 0)
            {
                if (leftPre.Length == rightPre.Length) return 0;
                return leftPre.Length == 0 ? 1 : -1;
            }
            int shared = Math.Min(leftPre.Length, rightPre.Length);
            for (int index = 0; index < shared; index++)
            {
                long leftNumber;
                long rightNumber;
                bool leftNumeric = long.TryParse(leftPre[index], NumberStyles.None, CultureInfo.InvariantCulture, out leftNumber);
                bool rightNumeric = long.TryParse(rightPre[index], NumberStyles.None, CultureInfo.InvariantCulture, out rightNumber);
                if (leftNumeric && rightNumeric)
                {
                    if (leftNumber != rightNumber) return leftNumber < rightNumber ? -1 : 1;
                }
                else if (leftNumeric != rightNumeric)
                {
                    return leftNumeric ? -1 : 1;
                }
                else
                {
                    int order = string.CompareOrdinal(leftPre[index], rightPre[index]);
                    if (order != 0) return order < 0 ? -1 : 1;
                }
            }
            if (leftPre.Length == rightPre.Length) return 0;
            return leftPre.Length < rightPre.Length ? -1 : 1;
        }

        private static bool TryVersionParts(string value, out int[] core, out string[] pre)
        {
            core = new int[0];
            pre = new string[0];
            if (string.IsNullOrEmpty(value)) return false;
            string text = value.Trim();
            if (text.StartsWith("v", StringComparison.OrdinalIgnoreCase)) text = text.Substring(1);
            int plus = text.IndexOf('+');
            if (plus >= 0) text = text.Substring(0, plus);
            int dash = text.IndexOf('-');
            string main = dash >= 0 ? text.Substring(0, dash) : text;
            if (dash >= 0)
            {
                string tail = text.Substring(dash + 1);
                if (tail.Length == 0) return false;
                pre = tail.Split('.');
                foreach (string part in pre) if (part.Length == 0) return false;
            }
            string[] numbers = main.Split('.');
            if (numbers.Length < 2 || numbers.Length > 4) return false;
            core = new int[numbers.Length];
            for (int index = 0; index < numbers.Length; index++)
            {
                if (!int.TryParse(numbers[index], NumberStyles.None, CultureInfo.InvariantCulture, out core[index])) return false;
            }
            return true;
        }

        // Needed sizes round up, so the number shown is never less than what is used.
        public static string Size(long bytes, bool roundUp)
        {
            double megabytes = bytes / 1048576.0;
            if (megabytes < 1000)
            {
                double shown = roundUp ? Math.Ceiling(megabytes / 10) * 10 : Math.Floor(megabytes);
                return shown.ToString("0", CultureInfo.InvariantCulture) + " MB";
            }
            double gigabytes = megabytes / 1024;
            double scaled = roundUp ? Math.Ceiling(gigabytes * 10) / 10 : Math.Floor(gigabytes * 10) / 10;
            return scaled.ToString(scaled >= 100 ? "0" : "0.#", CultureInfo.InvariantCulture) + " GB";
        }

        // Keeps the drive and as many trailing folders as fit.
        public static string Shorten(string path, double room, TextBlock like)
        {
            if (room <= 0 || View.Measure(path, like) <= room) return path;
            string[] parts = path.Split(new[] { '\\' }, StringSplitOptions.RemoveEmptyEntries);
            if (parts.Length < 2) return path;
            string head = (path.StartsWith("\\\\", StringComparison.Ordinal) ? "\\\\" : "") + parts[0] + "\\…";
            string best = head + "\\" + parts[parts.Length - 1];
            string tail = "";
            for (int index = parts.Length - 1; index > 0; index--)
            {
                tail = "\\" + parts[index] + tail;
                if (View.Measure(head + tail, like) > room) break;
                best = head + tail;
            }
            while (View.Measure(best, like) > room && best.Length > head.Length + 2)
            {
                best = head + best.Substring(head.Length + 1);
            }
            return best;
        }

        private static bool HasControl(string text)
        {
            foreach (char letter in text)
            {
                if (char.IsControl(letter)) return true;
            }
            return false;
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GetDiskFreeSpaceEx(string directory, out ulong available, out ulong total, out ulong free);
    }
}
