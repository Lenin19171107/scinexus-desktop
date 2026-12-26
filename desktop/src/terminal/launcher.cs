using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using Folder = System.Environment.SpecialFolder;

internal static class ShellLauncher
{
    private static string Get(string key)
    {
        return Environment.GetEnvironmentVariable(key);
    }

    private static string GetMachine(string key)
    {
        return Environment.GetEnvironmentVariable(key, EnvironmentVariableTarget.Machine);
    }

    private static void Fill(string key, string value)
    {
        if (string.IsNullOrEmpty(Get(key)) && !string.IsNullOrEmpty(value))
            Environment.SetEnvironmentVariable(key, value);
    }

    private static bool HasExe(string value)
    {
        return !string.IsNullOrEmpty(value) &&
            (";" + value + ";").IndexOf(";.EXE;", StringComparison.OrdinalIgnoreCase) >= 0;
    }

    private static string UserProfilePath()
    {
        string profile = Environment.GetFolderPath(Folder.UserProfile);
        if (!string.IsNullOrEmpty(profile)) return profile;
        string drive = Get("HOMEDRIVE");
        string home = Get("HOMEPATH");
        if (!string.IsNullOrEmpty(drive) && !string.IsNullOrEmpty(home)) return drive + home;
        return null;
    }

    private static void PrepareEnvironment()
    {
        if (!HasExe(Get("PATHEXT")))
        {
            string machine = GetMachine("PATHEXT");
            Environment.SetEnvironmentVariable("PATHEXT", HasExe(machine)
                ? machine
                : ".COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC;.CPL");
        }

        string profile = UserProfilePath();
        Fill("USERPROFILE", profile);
        Fill("APPDATA", Environment.GetFolderPath(Folder.ApplicationData));
        Fill("LOCALAPPDATA", Environment.GetFolderPath(Folder.LocalApplicationData));
        Fill("ProgramData", Environment.GetFolderPath(Folder.CommonApplicationData));
        Fill("ProgramFiles", Environment.GetFolderPath(Folder.ProgramFiles));
        Fill("ProgramFiles(x86)", Environment.GetFolderPath(Folder.ProgramFilesX86));
        Fill("CommonProgramFiles", Environment.GetFolderPath(Folder.CommonProgramFiles));
        Fill("CommonProgramFiles(x86)", Environment.GetFolderPath(Folder.CommonProgramFilesX86));

        string windows = Environment.GetFolderPath(Folder.Windows);
        Fill("SystemRoot", windows);
        Fill("windir", windows);
        string systemDirectory = Environment.SystemDirectory;
        string drive = null;
        try
        {
            drive = Path.GetPathRoot(systemDirectory).TrimEnd('\\');
        }
        catch
        {
        }
        Fill("SystemDrive", drive);
        if (!string.IsNullOrEmpty(systemDirectory))
            Fill("ComSpec", Path.Combine(systemDirectory, "cmd.exe"));
        if (Environment.Is64BitOperatingSystem)
            Fill("ProgramW6432", Get("ProgramFiles"));

        if (!string.IsNullOrEmpty(profile) && profile.Length >= 3 && profile[1] == ':')
        {
            Fill("HOMEDRIVE", profile.Substring(0, 2));
            Fill("HOMEPATH", profile.Substring(2));
        }

        string temp = Get("TEMP");
        if (string.IsNullOrEmpty(temp)) temp = Get("TMP");
        if (string.IsNullOrEmpty(temp))
        {
            string local = Get("LOCALAPPDATA");
            if (!string.IsNullOrEmpty(local)) temp = Path.Combine(local, "Temp");
        }
        if (string.IsNullOrEmpty(temp))
        {
            try
            {
                temp = Path.GetTempPath();
            }
            catch
            {
            }
        }
        Fill("TEMP", temp);
        Fill("TMP", temp);

        Fill("USERNAME", Environment.UserName);
        Fill("NUMBER_OF_PROCESSORS", Environment.ProcessorCount.ToString());
        string architecture = GetMachine("PROCESSOR_ARCHITECTURE");
        if (string.IsNullOrEmpty(architecture))
            architecture = Environment.Is64BitOperatingSystem ? "AMD64" : "x86";
        Fill("PROCESSOR_ARCHITECTURE", architecture);
        Fill("OS", "Windows_NT");
    }

    private static bool IsPowerShell7(string file)
    {
        if (string.IsNullOrEmpty(file) || file.Length < 3 || file[1] != ':' ||
            (file[2] != '\\' && file[2] != '/') ||
            !string.Equals(Path.GetFileName(file), "pwsh.exe", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(Path.GetFullPath(file), Assembly.GetExecutingAssembly().Location, StringComparison.OrdinalIgnoreCase))
            return false;

        try
        {
            FileVersionInfo version = FileVersionInfo.GetVersionInfo(file);
            if (string.Equals(version.ProductName, "PowerShell", StringComparison.OrdinalIgnoreCase))
                return version.FileMajorPart == 7;
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        catch (Win32Exception) { }

        // Store aliases and package-manager shims need a live check before forwarding any arguments.
        ProcessStartInfo probe = new ProcessStartInfo(file, "--version");
        probe.UseShellExecute = false;
        probe.CreateNoWindow = true;
        probe.WorkingDirectory = Path.GetDirectoryName(file);
        probe.RedirectStandardOutput = true;
        probe.RedirectStandardError = true;
        using (Process child = Process.Start(probe))
        {
            if (child == null) return false;
            if (!child.WaitForExit(5000))
            {
                child.Kill();
                return false;
            }
            return child.ExitCode == 0 && Regex.IsMatch(child.StandardOutput.ReadToEnd().Trim(),
                @"\APowerShell\s+7\.\d+\.\d+(?:[-+][\w.+-]+)?\z", RegexOptions.IgnoreCase);
        }
    }

    private static string ArgumentTail(string commandLine)
    {
        if (string.IsNullOrEmpty(commandLine)) return "";
        int start = 0;
        while (start < commandLine.Length && (commandLine[start] == ' ' || commandLine[start] == '\t')) start++;
        if (start >= commandLine.Length) return "";
        int end;
        if (commandLine[start] == '"')
        {
            end = commandLine.IndexOf('"', start + 1);
            if (end < 0) return "";
        }
        else
        {
            end = commandLine.IndexOfAny(new char[] { ' ', '\t' }, start);
            if (end < 0) return "";
        }
        int tail = end + 1;
        while (tail < commandLine.Length && (commandLine[tail] == ' ' || commandLine[tail] == '\t')) tail++;
        return tail < commandLine.Length ? commandLine.Substring(tail) : "";
    }

    private static bool TryLaunch(string file, string arguments, out int exitCode)
    {
        exitCode = 1;
        try
        {
            Environment.SetEnvironmentVariable("SHELL", file);
            ProcessStartInfo info = new ProcessStartInfo(file, arguments);
            info.UseShellExecute = false;
            string cwd = Environment.CurrentDirectory;
            if (!string.IsNullOrEmpty(cwd) && Directory.Exists(cwd)) info.WorkingDirectory = cwd;
            Process child = Process.Start(info);
            if (child == null) return false;
            using (child)
            {
                child.WaitForExit();
                exitCode = child.ExitCode;
                return true;
            }
        }
        catch (Win32Exception)
        {
            return false;
        }
        catch (IOException)
        {
            return false;
        }
        catch (InvalidOperationException)
        {
            return false;
        }
        catch (UnauthorizedAccessException)
        {
            return false;
        }
        catch (ArgumentException)
        {
            return false;
        }
    }

    private static int Main(string[] args)
    {
        try
        {
            Console.CancelKeyPress += delegate(object sender, ConsoleCancelEventArgs e)
            {
                e.Cancel = true;
            };
        }
        catch
        {
        }

        try
        {
            string file = Get("XDG_OSE_PWSH");
            Environment.SetEnvironmentVariable("XDG_OSE_PWSH", null);
            PrepareEnvironment();
            if (IsPowerShell7(file))
            {
                string tail = ArgumentTail(Environment.CommandLine);
                if (args.Length > 0 && (string.Equals(args[0], "-c", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(args[0], "-Command", StringComparison.OrdinalIgnoreCase)))
                    tail = "-NoProfile " + tail;
                int exitCode;
                if (TryLaunch(file, tail, out exitCode)) return exitCode;
            }
        }
        catch (Exception) { }

        const string message = "无法启动 PowerShell 7。请在“科研枢纽 → PowerShell 7…”中安装或重新检测，然后重启科研枢纽。\r\n" +
            "PowerShell 7 is required. Choose SciNexus → PowerShell 7… to install or check it, then restart SciNexus.\r\n";
        if (args.Length == 0 && Get("OPENSCIENCE_TERMINAL") == "1")
        {
            // Keep the guidance available until the terminal has connected and replayed its buffer.
            Console.Write(message);
            Console.WriteLine("按 Enter 关闭终端。Press Enter to close the terminal.");
            Console.ReadLine();
        }
        else
        {
            byte[] bytes = Encoding.UTF8.GetBytes(message);
            Console.OpenStandardError().Write(bytes, 0, bytes.Length);
        }
        return 127;
    }
}
