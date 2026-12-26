using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace OpenScienceSetup
{
    // The few Windows calls that WPF does not offer.
    internal static class Native
    {
        private const int CloakAttribute = 13;
        private const int DarkModeAttribute = 20;
        private const int CornerAttribute = 33;
        private const int BorderAttribute = 34;
        private const uint LimitedQuery = 0x1000;
        private const uint Synchronize = 0x100000;
        private const uint TimedOut = 0x102;

        // Rounded corners, dark system parts and a quiet silver edge. Unknown attributes are ignored by Windows.
        public static void Dress(IntPtr window)
        {
            SetAttribute(window, DarkModeAttribute, 1);
            SetAttribute(window, CornerAttribute, 2);
            SetAttribute(window, BorderAttribute, 0x47413E);
        }

        // A cloaked window is laid out and drawn but not shown, so the first visible frame is complete.
        public static void Cloak(IntPtr window, bool hidden)
        {
            SetAttribute(window, CloakAttribute, hidden ? 1 : 0);
        }

        // Lets the app that setup starts come to the front.
        public static void ShareForeground()
        {
            AllowSetForegroundWindow(-1);
        }

        public static IntPtr OpenProcess(int process)
        {
            return OpenProcess(LimitedQuery | Synchronize, false, process);
        }

        public static bool HasExited(IntPtr process)
        {
            return WaitForSingleObject(process, 0) != TimedOut;
        }

        public static int ExitCode(IntPtr process)
        {
            uint code;
            return GetExitCodeProcess(process, out code) ? unchecked((int)code) : -1;
        }

        // Everything the process has written to disk since it started.
        public static long WrittenBytes(IntPtr process)
        {
            Transfers transfers;
            return GetProcessIoCounters(process, out transfers) ? (long)transfers.WrittenBytes : 0;
        }

        // The programs inside the folders that are running now.
        public static List<int> Running(string[] folders)
        {
            var found = new List<int>();
            foreach (Process process in Process.GetProcesses())
            {
                using (process)
                {
                    if (IsUnder(ImagePath(process.Id), folders)) found.Add(process.Id);
                }
            }
            return found;
        }

        // Ends the programs inside the folders. Returns false when one of them keeps running.
        public static bool Stop(string[] folders)
        {
            for (int attempt = 0; attempt < 20; attempt++)
            {
                List<int> running = Running(folders);
                if (running.Count == 0) return true;
                foreach (int id in running)
                {
                    try
                    {
                        using (Process process = Process.GetProcessById(id)) process.Kill();
                    }
                    catch (ArgumentException) { } // It has ended by itself.
                    catch (InvalidOperationException) { } // It has ended by itself.
                    catch (Win32Exception) { } // It is ending, or it runs as administrator.
                }
                Thread.Sleep(250);
            }
            return false;
        }

        // True when a program inside the folder shows a window.
        public static bool ShowsWindow(string folder)
        {
            bool found = false;
            EnumWindows(delegate(IntPtr window, IntPtr parameter)
            {
                if (!IsWindowVisible(window)) return true;
                int process;
                GetWindowThreadProcessId(window, out process);
                found = IsUnder(ImagePath(process), new[] { folder });
                return !found;
            }, IntPtr.Zero);
            return found;
        }

        // Returns the chosen folder, or null when the dialog is cancelled.
        public static string PickFolder(IntPtr owner, string title, string start)
        {
            var dialog = (IFileDialog)new FileOpenDialog();
            try
            {
                uint options;
                dialog.GetOptions(out options);
                dialog.SetOptions(options | 0x20 | 0x40 | 0x8);
                dialog.SetTitle(title);
                if (start.Length > 0)
                {
                    IShellItem folder;
                    Guid item = typeof(IShellItem).GUID;
                    if (SHCreateItemFromParsingName(start, IntPtr.Zero, ref item, out folder) == 0) dialog.SetFolder(folder);
                }
                if (dialog.Show(owner) != 0) return null;
                IShellItem chosen;
                dialog.GetResult(out chosen);
                string path;
                chosen.GetDisplayName(0x80058000, out path);
                return path;
            }
            finally
            {
                Marshal.FinalReleaseComObject(dialog);
            }
        }

        private static bool IsUnder(string path, string[] folders)
        {
            foreach (string folder in folders)
            {
                if (Paths.IsInside(path, folder)) return true;
            }
            return false;
        }

        private static string ImagePath(int process)
        {
            IntPtr handle = OpenProcess(LimitedQuery, false, process);
            if (handle == IntPtr.Zero) return "";
            try
            {
                var path = new StringBuilder(1024);
                int length = path.Capacity;
                return QueryFullProcessImageName(handle, 0, path, ref length) ? path.ToString() : "";
            }
            finally
            {
                CloseHandle(handle);
            }
        }

        private static void SetAttribute(IntPtr window, int attribute, int value)
        {
            DwmSetWindowAttribute(window, attribute, ref value, sizeof(int));
        }

        private delegate bool WindowVisitor(IntPtr window, IntPtr parameter);

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool AllowSetForegroundWindow(int process);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool EnumWindows(WindowVisitor visitor, IntPtr parameter);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool IsWindowVisible(IntPtr window);

        [DllImport("user32.dll")]
        private static extern int GetWindowThreadProcessId(IntPtr window, out int process);

        [DllImport("kernel32.dll")]
        private static extern IntPtr OpenProcess(uint access, [MarshalAs(UnmanagedType.Bool)] bool inherit, int process);

        [DllImport("kernel32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool CloseHandle(IntPtr handle);

        [DllImport("kernel32.dll")]
        private static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);

        [DllImport("kernel32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GetExitCodeProcess(IntPtr process, out uint code);

        [DllImport("kernel32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GetProcessIoCounters(IntPtr process, out Transfers transfers);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder path, ref int length);

        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        private static extern int SHCreateItemFromParsingName(string path, IntPtr context, ref Guid type, out IShellItem item);

        [StructLayout(LayoutKind.Sequential)]
        private struct Transfers
        {
            public ulong Reads;
            public ulong Writes;
            public ulong Others;
            public ulong ReadBytes;
            public ulong WrittenBytes;
            public ulong OtherBytes;
        }

        [ComImport, Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")]
        private class FileOpenDialog
        {
        }

        [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IShellItem
        {
            void BindToHandler(IntPtr context, ref Guid handler, ref Guid type, out IntPtr result);
            void GetParent(out IShellItem parent);
            void GetDisplayName(uint kind, [MarshalAs(UnmanagedType.LPWStr)] out string name);
        }

        [ComImport, Guid("42F85136-DB7E-439C-85F1-E4075D135FC8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IFileDialog
        {
            [PreserveSig]
            int Show(IntPtr owner);
            void SetFileTypes(uint count, IntPtr types);
            void SetFileTypeIndex(uint index);
            void GetFileTypeIndex(out uint index);
            void Advise(IntPtr events, out uint cookie);
            void Unadvise(uint cookie);
            void SetOptions(uint options);
            void GetOptions(out uint options);
            void SetDefaultFolder(IShellItem folder);
            void SetFolder(IShellItem folder);
            void GetFolder(out IShellItem folder);
            void GetCurrentSelection(out IShellItem item);
            void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
            void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
            void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
            void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
            void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
            void GetResult(out IShellItem item);
        }
    }
}
