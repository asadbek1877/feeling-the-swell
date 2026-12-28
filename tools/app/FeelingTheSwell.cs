// FeelingTheSwell.exe: the whole game in one file. It serves the packed game to this computer only
// and shows it in a window of its own, drawn by the installed Chrome or Edge.
// Built by tools/app/build.mjs with the C# 5 compiler that is part of Windows.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Feeling the Swell")]
[assembly: AssemblyProduct("Feeling the Swell")]
[assembly: AssemblyVersion("0.2.0.0")]

static class FeelingTheSwell
{
    /// The save belongs to the address, so the port should stay the same.
    const int FirstPort = 47315;
    static readonly string Home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Feeling the Swell");
    static readonly string Beside = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
    static readonly Assembly Me = Assembly.GetExecutingAssembly();
    static readonly HashSet<string> Files = new HashSet<string>(Me.GetManifestResourceNames());
    static readonly string Build = "\"" + Me.ManifestModule.ModuleVersionId.ToString("N") + "\"";

    static int port;
    static string card = "strong", save = "";
    static bool vsync;
    static Process window;
    /// Set while one window is being replaced by another.
    static volatile bool again;

    [STAThread]
    static int Main()
    {
        bool first;
        using (var one = new Mutex(true, "FeelingTheSwell.Game", out first))
        using (var show = new EventWaitHandle(false, EventResetMode.AutoReset, "FeelingTheSwell.Show"))
        {
            if (!first)
            {
                // It runs already: that one comes to the front.
                AllowSetForegroundWindow(-1);
                show.Set();
                return 0;
            }
            string browser = FindBrowser();
            if (browser == null)
            {
                bool russian = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "ru";
                MessageBox.Show(russian ? "Для игры нужен браузер Google Chrome или Microsoft Edge." : "The game needs Google Chrome or Microsoft Edge.", "Feeling the Swell", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return 1;
            }
            // The game had another name before: its folder with the save moves along.
            string before = Path.Combine(Path.GetDirectoryName(Home), "Overcrest");
            if (!Directory.Exists(Home) && Directory.Exists(before)) try { Directory.Move(before, Home); } catch (IOException) { }
            Directory.CreateDirectory(Home);
            ReadSettings();
            var listener = Listen();
            var server = new Thread(() => Accept(listener)) { IsBackground = true };
            server.Start();
            var caller = new Thread(() => { while (true) { show.WaitOne(); ToFront(); } }) { IsBackground = true };
            caller.Start();
            IntPtr job = MakeJob();
            do
            {
                again = false;
                Open(browser, job);
                window.WaitForExit();
            } while (again);
            listener.Stop();
            GC.KeepAlive(job);
            return 0;
        }
    }

    static string FindBrowser()
    {
        var roots = new[] { Environment.GetEnvironmentVariable("ProgramW6432"), Environment.GetEnvironmentVariable("ProgramFiles"), Environment.GetEnvironmentVariable("ProgramFiles(x86)"), Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData) };
        foreach (var name in new[] { @"Google\Chrome\Application\chrome.exe", @"Microsoft\Edge\Application\msedge.exe" })
            foreach (var root in roots)
                if (!string.IsNullOrEmpty(root) && File.Exists(Path.Combine(root, name))) return Path.Combine(root, name);
        return null;
    }

    static void ReadSettings()
    {
        try
        {
            string file = Path.Combine(Home, "settings.txt");
            if (File.Exists(file))
            {
                string text = File.ReadAllText(file);
                if (text.Contains("card=saving")) card = "saving";
                vsync = text.Contains("vsync=on");
            }
            else
            {
                // The very first start: a save laid beside the program is taken along.
                string given = Path.Combine(Beside, "save.txt");
                if (File.Exists(given)) save = Regex.Replace(File.ReadAllText(given), @"[^\w-]", "");
            }
            WriteSettings();
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }
    static void WriteSettings()
    {
        File.WriteAllText(Path.Combine(Home, "settings.txt"), "card=" + card + "\r\nvsync=" + (vsync ? "on" : "off") + "\r\n");
    }

    static void Open(string browser, IntPtr job)
    {
        var a = new StringBuilder();
        a.Append("--user-data-dir=\"" + Path.Combine(Home, "window") + "\"");
        a.Append(card == "saving" ? " --force_low_power_gpu" : " --force_high_performance_gpu");
        // Without these two a page never draws more often than the screen shows.
        if (!vsync) a.Append(" --disable-gpu-vsync --disable-frame-rate-limit");
        a.Append(" --start-maximized --no-first-run --no-default-browser-check --disable-extensions --disable-sync --hide-crash-restore-bubble");
        a.Append(" --autoplay-policy=no-user-gesture-required --disable-features=Translate,MediaRouter");
        a.Append(" --app=http://127.0.0.1:" + port + "/" + (save == "" ? "" : "#save=" + save));
        save = "";
        window = Process.Start(new ProcessStartInfo(browser, a.ToString()) { UseShellExecute = false });
        // Should this program ever be ended, the window goes with it: nobody would serve it.
        AssignProcessToJobObject(job, window.Handle);
    }

    static void Reopen()
    {
        Thread.Sleep(250); // the answer has to arrive first
        again = true;
        var old = window;
        old.Refresh();
        old.CloseMainWindow();
        if (!old.WaitForExit(6000)) old.Kill();
    }

    static void ToFront()
    {
        try
        {
            window.Refresh();
            IntPtr h = window.MainWindowHandle;
            if (h == IntPtr.Zero) return;
            if (IsIconic(h)) ShowWindow(h, 9);
            SetForegroundWindow(h);
        }
        catch (InvalidOperationException) { }
    }

    // ---- The server ----

    static TcpListener Listen()
    {
        for (port = FirstPort; ; port++)
        {
            var l = new TcpListener(IPAddress.Loopback, port) { ExclusiveAddressUse = true };
            try { l.Start(64); return l; }
            catch (SocketException) { if (port > FirstPort + 20) throw; }
        }
    }

    static void Accept(TcpListener listener)
    {
        while (true)
        {
            TcpClient c;
            try { c = listener.AcceptTcpClient(); }
            catch (SocketException) { return; }
            catch (ObjectDisposedException) { return; }
            new Thread(() =>
            {
                try { using (c) Talk(c.GetStream(), c); }
                catch (IOException) { }
                catch (SocketException) { }
                catch (ObjectDisposedException) { }
            }, 256 * 1024) { IsBackground = true }.Start();
        }
    }

    static readonly Dictionary<string, string> Types = new Dictionary<string, string> {
        { ".html", "text/html; charset=utf-8" }, { ".js", "text/javascript; charset=utf-8" }, { ".css", "text/css; charset=utf-8" }, { ".json", "application/json" },
        { ".webp", "image/webp" }, { ".png", "image/png" }, { ".mp3", "audio/mpeg" }, { ".woff2", "font/woff2" }, { ".bin", "application/octet-stream" } };

    static void Talk(NetworkStream s, TcpClient c)
    {
        c.NoDelay = true;
        var input = new BufferedStream(s, 8192);
        string host = "127.0.0.1:" + port;
        while (true)
        {
            string line = ReadLine(input);
            if (string.IsNullOrEmpty(line)) return;
            var head = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            for (string h; !string.IsNullOrEmpty(h = ReadLine(input)); )
            {
                int k = h.IndexOf(':');
                if (k > 0) head[h.Substring(0, k)] = h.Substring(k + 1).Trim();
                if (head.Count > 100) return;
            }
            var parts = line.Split(' ');
            if (parts.Length < 2) return;
            string method = parts[0], path = parts[1].Split('?')[0], value;
            // Only this address: no other site may reach the game through a name of its own.
            if (!head.TryGetValue("Host", out value) || value != host) { Send(s, 403, "text/plain", new byte[0]); return; }
            if (path == "/__card")
            {
                if (method == "GET")
                {
                    Send(s, 200, "application/json", Encoding.ASCII.GetBytes("{\"ok\":true,\"app\":true,\"card\":\"" + card + "\",\"vsync\":" + (vsync ? "true" : "false") + "}"));
                    continue;
                }
                int length;
                if (method != "POST" || !head.TryGetValue("Origin", out value) || value != "http://" + host || !head.TryGetValue("Content-Length", out value) || !int.TryParse(value, out length) || length < 0 || length > 64000) { Send(s, 400, "text/plain", new byte[0]); return; }
                var body = new byte[length];
                for (int n = 0; n < length; ) { int got = input.Read(body, n, length - n); if (got <= 0) return; n += got; }
                string text = Encoding.ASCII.GetString(body);
                var wantCard = Regex.Match(text, "\"card\":\"(strong|saving)\"");
                var wantSync = Regex.Match(text, "\"vsync\":(true|false)");
                var wantSave = Regex.Match(text, "\"save\":\"([\\w-]*)\"");
                if (!wantCard.Success || !wantSync.Success || !wantSave.Success) { Send(s, 400, "text/plain", new byte[0]); return; }
                card = wantCard.Groups[1].Value;
                vsync = wantSync.Groups[1].Value == "true";
                save = wantSave.Groups[1].Value;
                try { WriteSettings(); } catch (IOException) { } catch (UnauthorizedAccessException) { }
                Send(s, 200, "application/json", Encoding.ASCII.GetBytes("{\"ok\":true}"));
                new Thread(Reopen) { IsBackground = true }.Start();
                continue;
            }
            string name = path == "/" ? "index.html" : Uri.UnescapeDataString(path.Substring(1));
            if (method != "GET" || !Files.Contains(name)) { Send(s, 404, "text/plain", new byte[0]); continue; }
            if (head.TryGetValue("If-None-Match", out value) && value == Build) { Send(s, 304, null, new byte[0]); continue; }
            using (var file = Me.GetManifestResourceStream(name))
            {
                var data = new byte[file.Length];
                for (int n = 0; n < data.Length; ) n += file.Read(data, n, data.Length - n);
                string type;
                if (!Types.TryGetValue(Path.GetExtension(name), out type)) type = "application/octet-stream";
                Send(s, 200, type, data);
            }
        }
    }

    static string ReadLine(Stream s)
    {
        var b = new StringBuilder();
        for (int c; (c = s.ReadByte()) >= 0; )
        {
            if (c == '\n') return b.ToString().TrimEnd('\r');
            if (b.Length > 16000) return null;
            b.Append((char)c);
        }
        return null;
    }

    static void Send(Stream s, int status, string type, byte[] data)
    {
        string head = "HTTP/1.1 " + status + (status == 200 ? " OK" : status == 304 ? " Not Modified" : " No") + "\r\n"
            + (type == null ? "" : "Content-Type: " + type + "\r\n") + "Content-Length: " + data.Length + "\r\nETag: " + Build + "\r\nCache-Control: no-cache\r\nX-Content-Type-Options: nosniff\r\n\r\n";
        var h = Encoding.ASCII.GetBytes(head);
        s.Write(h, 0, h.Length);
        s.Write(data, 0, data.Length);
    }

    // ---- Windows ----

    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int process);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int how);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr security, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int kind, IntPtr info, int size);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

    [StructLayout(LayoutKind.Sequential)]
    struct Limits
    {
        public long PerProcessTime, PerJobTime;
        public uint Flags;
        public UIntPtr MinWorkingSet, MaxWorkingSet;
        public uint ActiveProcesses;
        public UIntPtr Affinity;
        public uint Priority, Scheduling;
        public ulong Reads, Writes, Others, ReadBytes, WriteBytes, OtherBytes;
        public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob;
    }

    /// A job whose processes end together with this program.
    static IntPtr MakeJob()
    {
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        var l = new Limits { Flags = 0x2000 /* kill on close */ | 0x800 /* breakaway allowed */ };
        int size = Marshal.SizeOf(l);
        IntPtr p = Marshal.AllocHGlobal(size);
        Marshal.StructureToPtr(l, p, false);
        SetInformationJobObject(job, 9, p, size);
        Marshal.FreeHGlobal(p);
        return job;
    }
}
