// 超拼 iOA 登录框填写助手。装在 Program Files 旁，由私人口袋主进程调用。
// 邮箱/密码只进出 Windows 凭据管理器；动态验证码由主进程经标准输入传入。
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;

internal static class Program
{
    private static string Target = "HaxunVPN/login";
    private static string ClientPath = "";
    private static string WindowClass = "WailsWebviewWindow";
    private static string WindowTitle = "";
    private static int IntervalMs = 1500;
    private static int ParentPid = 0;

    private static int Main(string[] args)
    {
        Console.InputEncoding = Encoding.UTF8;
        Console.OutputEncoding = Encoding.UTF8;
        string op = null;
        for (int i = 0; i < args.Length; i++)
        {
            string key = args[i];
            string value = i + 1 < args.Length ? args[i + 1] : "";
            switch (key)
            {
                case "-Op": op = value; i++; break;
                case "-Target": Target = value; i++; break;
                case "-ClientPath": ClientPath = value; i++; break;
                case "-WindowClass": WindowClass = value; i++; break;
                case "-WindowTitle": WindowTitle = value; i++; break;
                case "-IntervalMs":
                    int.TryParse(value, out IntervalMs);
                    if (IntervalMs < 200) IntervalMs = 200;
                    i++;
                    break;
                case "-ParentPid":
                    int.TryParse(value, out ParentPid);
                    i++;
                    break;
            }
        }

        try
        {
            switch (op)
            {
                case "query":
                    string account = TestLoginSaved();
                    if (account != null) WriteJson("{\"saved\":true,\"account\":" + JsonString(account) + "}");
                    else WriteJson("{\"saved\":false,\"account\":\"\"}");
                    return 0;
                case "save":
                    DoSave();
                    WriteJson("{\"ok\":true}");
                    return 0;
                case "forget":
                    Cred.CredDelete(Target, 1, 0);
                    WriteJson("{\"ok\":true}");
                    return 0;
                case "tick":
                    TickInput tickInput = ReadTickInput();
                    WriteJson("{\"phase\":" + JsonString(InvokeTick(tickInput.Totp, tickInput.Login)) + "}");
                    return 0;
                case "watch":
                    string last = "";
                    while (ParentAlive())
                    {
                        string phase;
                        try { phase = InvokeTick(null, null); }
                        catch { phase = "failed"; }
                        if (phase != last)
                        {
                            WriteJson("{\"phase\":" + JsonString(phase) + "}");
                            last = phase;
                        }
                        Thread.Sleep(IntervalMs);
                    }
                    return 0;
                default:
                    Console.Error.WriteLine("未知操作");
                    return 2;
            }
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine(ex.Message);
            return 1;
        }
    }

    private sealed class TickInput
    {
        public string Totp;
        public Secret Login;
    }

    /// <summary>
    /// 旧助手只收一行验证码。新协议三行：账号、密码 Base64、验证码。有账号就不再读凭据管理器。
    /// </summary>
    private static TickInput ReadTickInput()
    {
        using (var reader = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false)))
        {
            string first = reader.ReadLine();
            string second = reader.ReadLine();
            if (second == null)
            {
                return new TickInput
                {
                    Totp = string.IsNullOrWhiteSpace(first) ? null : first.Trim(),
                    Login = null
                };
            }
            string third = reader.ReadLine();
            Secret login = null;
            if (!string.IsNullOrWhiteSpace(first))
            {
                byte[] plain;
                try { plain = Convert.FromBase64String(second ?? ""); }
                catch { plain = new byte[0]; }
                byte[] secretBytes = Encoding.Convert(Encoding.UTF8, Encoding.Unicode, plain);
                login = new Secret { UserName = first.Trim(), Bytes = secretBytes };
            }
            return new TickInput
            {
                Totp = string.IsNullOrWhiteSpace(third) ? null : third.Trim(),
                Login = login
            };
        }
    }

    private static void DoSave()
    {
        string userName;
        string encoded;
        using (var reader = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false)))
        {
            userName = reader.ReadLine();
            encoded = reader.ReadLine();
        }
        if (string.IsNullOrWhiteSpace(userName)) throw new Exception("登录信息不完整");

        byte[] secretBytes;
        if (string.IsNullOrEmpty(encoded))
        {
            var existing = ReadSecretBytes();
            if (existing == null) throw new Exception("还没有保存过密码");
            secretBytes = existing.Bytes;
        }
        else
        {
            byte[] plain;
            try { plain = Convert.FromBase64String(encoded); }
            catch { throw new Exception("登录信息无法读取"); }
            secretBytes = Encoding.Convert(Encoding.UTF8, Encoding.Unicode, plain);
            Array.Clear(plain, 0, plain.Length);
        }
        try { SaveLogin(userName.Trim(), secretBytes); }
        finally { Array.Clear(secretBytes, 0, secretBytes.Length); }
    }

    private static string InvokeTick(string totpCode, Secret providedLogin)
    {
        var snap = GetLoginSnapshot();
        if (!snap.Window) return "no-client";
        if (snap.CodeVisible && snap.Password == "missing")
        {
            if (!string.IsNullOrEmpty(totpCode) && snap.Code == "empty" && snap.CodeEdit != null)
            {
                var pattern = snap.CodeEdit.GetCurrentPattern(ValuePattern.Pattern) as ValuePattern;
                if (pattern == null || pattern.Current.IsReadOnly) return "failed";
                pattern.SetValue(totpCode);
                Thread.Sleep(200);
                return "code-filled";
            }
            return "mfa";
        }
        if (snap.Password == "missing") return "no-form";
        if (snap.Password == "disabled") return "busy";

        bool fillEmail = snap.Email == "empty";
        bool fillPassword = snap.Password == "empty";
        if (!fillEmail && !fillPassword) return "present";

        var login = providedLogin ?? ReadSecretBytes();
        if (login == null) return "no-login";
        try
        {
            if (fillEmail && snap.EmailEdit != null)
            {
                var pattern = snap.EmailEdit.GetCurrentPattern(ValuePattern.Pattern) as ValuePattern;
                if (pattern == null || pattern.Current.IsReadOnly) return "failed";
                pattern.SetValue(login.UserName);
                Thread.Sleep(300);
                snap = GetLoginSnapshot();
                if (snap.PasswordEdit == null) return "failed";
            }
            if (snap.Password == "empty" && snap.PasswordEdit != null)
            {
                var pattern = snap.PasswordEdit.GetCurrentPattern(ValuePattern.Pattern) as ValuePattern;
                if (pattern == null || pattern.Current.IsReadOnly) return "failed";
                int expectedLength = Encoding.Unicode.GetCharCount(login.Bytes);
                pattern.SetValue(Encoding.Unicode.GetString(login.Bytes));
                Thread.Sleep(200);
                if (GetEditText(snap.PasswordEdit).Length != expectedLength) return "failed";
            }
        }
        finally
        {
            Array.Clear(login.Bytes, 0, login.Bytes.Length);
        }
        return "filled";
    }

    private static Snap GetLoginSnapshot()
    {
        IntPtr render = GetClientRender();
        if (render == IntPtr.Zero)
        {
            return new Snap { Window = false, Email = "missing", Password = "missing", Code = "missing", CodeVisible = false };
        }

        AutomationElement root = AutomationElement.FromHandle(render);
        var condition = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit);
        AutomationElementCollection edits = root.FindAll(TreeScope.Descendants, condition);
        AutomationElement email = null, password = null, code = null;
        foreach (AutomationElement edit in edits)
        {
            string name = edit.Current.Name ?? "";
            if (name == "公司邮箱") email = edit;
            else if (name == "账号密码" && edit.Current.IsPassword) password = edit;
            else if (name == "动态验证码") code = edit;
        }

        return new Snap
        {
            Window = true,
            Email = email == null ? "missing" : (string.IsNullOrEmpty(GetEditText(email)) ? "empty" : "filled"),
            Password = password == null ? "missing" : (!password.Current.IsEnabled ? "disabled" : (string.IsNullOrEmpty(GetEditText(password)) ? "empty" : "filled")),
            Code = code == null ? "missing" : (string.IsNullOrEmpty(GetEditText(code)) ? "empty" : "filled"),
            CodeVisible = code != null,
            EmailEdit = email,
            PasswordEdit = password,
            CodeEdit = code
        };
    }

    private static string GetEditText(AutomationElement edit)
    {
        object patternObj;
        if (edit.TryGetCurrentPattern(ValuePattern.Pattern, out patternObj))
        {
            return ((ValuePattern)patternObj).Current.Value ?? "";
        }
        return edit.Current.Name ?? "";
    }

    private static IntPtr GetClientRender()
    {
        if (string.IsNullOrEmpty(ClientPath)) return IntPtr.Zero;
        string expected = Path.GetFullPath(ClientPath);
        string name = Path.GetFileNameWithoutExtension(expected);
        foreach (Process process in Process.GetProcessesByName(name))
        {
            string path;
            try { path = process.MainModule.FileName; }
            catch { continue; }
            if (!string.Equals(path, expected, StringComparison.OrdinalIgnoreCase)) continue;
            IntPtr render = FindRender((uint)process.Id, WindowClass, WindowTitle);
            if (render != IntPtr.Zero) return render;
        }
        return IntPtr.Zero;
    }

    private static IntPtr FindRender(uint pid, string windowClass, string title)
    {
        IntPtr found = IntPtr.Zero;
        IntPtr top = IntPtr.Zero;
        Native.EnumWindows((h, l) =>
        {
            uint windowPid;
            Native.GetWindowThreadProcessId(h, out windowPid);
            if (windowPid != pid || !Native.IsWindowVisible(h)) return true;
            var cls = new StringBuilder(256);
            Native.GetClassName(h, cls, cls.Capacity);
            if (cls.ToString() != windowClass) return true;
            var text = new StringBuilder(512);
            Native.GetWindowText(h, text, text.Capacity);
            if (text.ToString() != title) return true;
            top = h;
            Native.EnumChildWindows(h, (ch, l2) =>
            {
                var childCls = new StringBuilder(256);
                Native.GetClassName(ch, childCls, childCls.Capacity);
                if (childCls.ToString() == "Chrome_RenderWidgetHostHWND") found = ch;
                return true;
            }, IntPtr.Zero);
            return false;
        }, IntPtr.Zero);
        return found != IntPtr.Zero ? found : top;
    }

    private static string TestLoginSaved()
    {
        IntPtr ptr;
        if (!Cred.CredRead(Target, 1, 0, out ptr) || ptr == IntPtr.Zero) return null;
        try
        {
            var cred = (Cred.CREDENTIAL)Marshal.PtrToStructure(ptr, typeof(Cred.CREDENTIAL));
            return cred.UserName;
        }
        finally { Cred.CredFree(ptr); }
    }

    private sealed class Secret
    {
        public string UserName;
        public byte[] Bytes;
    }

    private static Secret ReadSecretBytes()
    {
        IntPtr ptr;
        if (!Cred.CredRead(Target, 1, 0, out ptr) || ptr == IntPtr.Zero) return null;
        try
        {
            var cred = (Cred.CREDENTIAL)Marshal.PtrToStructure(ptr, typeof(Cred.CREDENTIAL));
            if (cred.CredentialBlob == IntPtr.Zero || cred.CredentialBlobSize == 0) return null;
            byte[] bytes = new byte[cred.CredentialBlobSize];
            Marshal.Copy(cred.CredentialBlob, bytes, 0, bytes.Length);
            return new Secret { UserName = cred.UserName ?? "", Bytes = bytes };
        }
        finally { Cred.CredFree(ptr); }
    }

    private static void SaveLogin(string userName, byte[] secretBytes)
    {
        IntPtr blob = Marshal.AllocHGlobal(secretBytes.Length);
        try
        {
            Marshal.Copy(secretBytes, 0, blob, secretBytes.Length);
            var cred = new Cred.CREDENTIAL
            {
                Type = 1,
                TargetName = Target,
                UserName = userName,
                CredentialBlobSize = (uint)secretBytes.Length,
                CredentialBlob = blob,
                Persist = 1
            };
            if (!Cred.CredWrite(ref cred, 0)) throw new Exception("写入凭据管理器失败");
        }
        finally { Marshal.FreeHGlobal(blob); }
    }

    private static bool ParentAlive()
    {
        if (ParentPid <= 0) return true;
        try
        {
            Process parent = Process.GetProcessById(ParentPid);
            return !parent.HasExited;
        }
        catch { return false; }
    }

    private static void WriteJson(string json)
    {
        byte[] bytes = Encoding.UTF8.GetBytes(json + "\n");
        Stream stream = Console.OpenStandardOutput();
        stream.Write(bytes, 0, bytes.Length);
        stream.Flush();
    }

    private static string JsonString(string value)
    {
        if (value == null) return "null";
        var sb = new StringBuilder("\"");
        foreach (char c in value)
        {
            switch (c)
            {
                case '\\': sb.Append("\\\\"); break;
                case '"': sb.Append("\\\""); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < 0x20) sb.AppendFormat("\\u{0:x4}", (int)c);
                    else sb.Append(c);
                    break;
            }
        }
        sb.Append('"');
        return sb.ToString();
    }

    private sealed class Snap
    {
        public bool Window;
        public string Email;
        public string Password;
        public string Code;
        public bool CodeVisible;
        public AutomationElement EmailEdit;
        public AutomationElement PasswordEdit;
        public AutomationElement CodeEdit;
    }

    private static class Cred
    {
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct CREDENTIAL
        {
            public uint Flags;
            public uint Type;
            public string TargetName;
            public string Comment;
            public long LastWritten;
            public uint CredentialBlobSize;
            public IntPtr CredentialBlob;
            public uint Persist;
            public uint AttributeCount;
            public IntPtr Attributes;
            public string TargetAlias;
            public string UserName;
        }

        [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        public static extern bool CredWrite(ref CREDENTIAL credential, uint flags);

        [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        public static extern bool CredRead(string target, uint type, uint reservedFlag, out IntPtr credential);

        [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        public static extern bool CredDelete(string target, uint type, uint flags);

        [DllImport("advapi32.dll")]
        public static extern void CredFree(IntPtr cred);
    }

    private static class Native
    {
        public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr hWnd, EnumProc cb, IntPtr lParam);
        [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
        [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
        [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder s, int n);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder s, int n);
    }
}
