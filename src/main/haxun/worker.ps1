# 超拼 iOA 登录框自动填写。邮箱和密码只进出 Windows 凭据管理器。
# 阶段判断与 src/shared/haxun-autofill.ts 的 planFill 一致：不填动态验证码，不点击登录。
# 密码只经过 .NET 调用，不交给任何 cmdlet，避免被 PowerShell 模块日志记下参数。
param(
    [Parameter(Mandatory = $true)][ValidateSet('query', 'save', 'forget', 'watch')][string]$Op,
    [Parameter(Mandatory = $true)][string]$Target,
    [int]$ParentPid = 0,
    [string]$ClientPath = '',
    [string]$WindowClass = 'WailsWebviewWindow',
    [string]$WindowTitle = '',
    [int]$IntervalMs = 1500
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8

Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class HaxunCred {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct CREDENTIAL {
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
public static class HaxunWindow {
    public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr hWnd, EnumProc cb, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder s, int n);
    // 只认指定进程里、类名和标题都对得上的可见顶层窗口；优先取网页渲染子窗口，
    // 浏览器内核走原生 UIA 时没有这个子窗口，就用顶层窗口本身
    public static IntPtr FindRender(uint pid, string windowClass, string title) {
        IntPtr found = IntPtr.Zero;
        IntPtr top = IntPtr.Zero;
        EnumWindows((h, l) => {
            uint windowPid;
            GetWindowThreadProcessId(h, out windowPid);
            if (windowPid != pid || !IsWindowVisible(h)) return true;
            var cls = new StringBuilder(256);
            GetClassName(h, cls, cls.Capacity);
            if (cls.ToString() != windowClass) return true;
            var text = new StringBuilder(512);
            GetWindowText(h, text, text.Capacity);
            if (text.ToString() != title) return true;
            top = h;
            EnumChildWindows(h, (ch, l2) => {
                var childCls = new StringBuilder(256);
                GetClassName(ch, childCls, childCls.Capacity);
                if (childCls.ToString() == "Chrome_RenderWidgetHostHWND") found = ch;
                return true;
            }, IntPtr.Zero);
            return false;
        }, IntPtr.Zero);
        return found != IntPtr.Zero ? found : top;
    }
}
"@

function Write-Json($obj) {
    $json = ($obj | ConvertTo-Json -Compress) + "`n"
    $bytes = [Text.Encoding]::UTF8.GetBytes($json)
    $stream = [Console]::OpenStandardOutput()
    $stream.Write($bytes, 0, $bytes.Length)
    $stream.Flush()
}

function Save-Login([string]$userName, [byte[]]$secretBytes) {
    $blob = [Runtime.InteropServices.Marshal]::AllocHGlobal($secretBytes.Length)
    try {
        [Runtime.InteropServices.Marshal]::Copy($secretBytes, 0, $blob, $secretBytes.Length)
        $cred = New-Object HaxunCred+CREDENTIAL
        $cred.Type = 1
        $cred.TargetName = $Target
        $cred.UserName = $userName
        $cred.Comment = "超拼iOA零信任登录"
        $cred.CredentialBlobSize = [uint32]$secretBytes.Length
        $cred.CredentialBlob = $blob
        $cred.Persist = 2
        if (-not [HaxunCred]::CredWrite([ref]$cred, 0)) {
            throw "写入凭据管理器失败"
        }
    } finally {
        $blank = New-Object byte[] $secretBytes.Length
        [Runtime.InteropServices.Marshal]::Copy($blank, 0, $blob, $blank.Length)
        [Runtime.InteropServices.Marshal]::FreeHGlobal($blob)
    }
}

function Read-SecretBytes {
    $ptr = [IntPtr]::Zero
    if (-not [HaxunCred]::CredRead($Target, 1, 0, [ref]$ptr) -or $ptr -eq [IntPtr]::Zero) { return $null }
    try {
        $cred = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][HaxunCred+CREDENTIAL])
        if ($cred.CredentialBlobSize -eq 0 -or $cred.CredentialBlob -eq [IntPtr]::Zero) { return $null }
        $raw = New-Object byte[] $cred.CredentialBlobSize
        [Runtime.InteropServices.Marshal]::Copy($cred.CredentialBlob, $raw, 0, $raw.Length)
        return @{ UserName = [string]$cred.UserName; Bytes = $raw }
    } finally {
        [HaxunCred]::CredFree($ptr)
    }
}

function Test-LoginSaved {
    $ptr = [IntPtr]::Zero
    if (-not [HaxunCred]::CredRead($Target, 1, 0, [ref]$ptr) -or $ptr -eq [IntPtr]::Zero) { return $null }
    try {
        $cred = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][HaxunCred+CREDENTIAL])
        if ($cred.CredentialBlobSize -eq 0) { return $null }
        return [string]$cred.UserName
    } finally {
        [HaxunCred]::CredFree($ptr)
    }
}

function Get-EditText($edit) {
    $pattern = $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    return [string]$pattern.Current.Value
}

# 只接受装在 ClientPath 的那个程序；路径对不上（同名的其它 exe）一律当作没打开
function Get-ClientRender {
    if ([string]::IsNullOrEmpty($ClientPath)) { return [IntPtr]::Zero }
    $expected = [IO.Path]::GetFullPath($ClientPath)
    $name = [IO.Path]::GetFileNameWithoutExtension($expected)
    foreach ($process in [Diagnostics.Process]::GetProcessesByName($name)) {
        try {
            $path = $process.MainModule.FileName
        } catch {
            continue
        }
        if (-not [string]::Equals($path, $expected, [StringComparison]::OrdinalIgnoreCase)) { continue }
        $render = [HaxunWindow]::FindRender([uint32]$process.Id, $WindowClass, $WindowTitle)
        if ($render -ne [IntPtr]::Zero) { return $render }
    }
    return [IntPtr]::Zero
}

function Get-LoginSnapshot {
    $render = Get-ClientRender
    if ($render -eq [IntPtr]::Zero) {
        return @{ window = $false; email = 'missing'; password = 'missing'; codeVisible = $false }
    }
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($render)
    $condition = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Edit
    )
    $edits = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition)
    $email = $null
    $password = $null
    $code = $null
    foreach ($edit in $edits) {
        switch ($edit.Current.Name) {
            "公司邮箱" { $email = $edit }
            "账号密码" { if ($edit.Current.IsPassword) { $password = $edit } }
            "动态验证码" { $code = $edit }
        }
    }
    $emailState = 'missing'
    if ($email) {
        $emailState = $(if ([string]::IsNullOrEmpty((Get-EditText $email))) { 'empty' } else { 'filled' })
    }
    $passwordState = 'missing'
    if ($password) {
        if (-not $password.Current.IsEnabled) {
            $passwordState = 'disabled'
        } elseif ([string]::IsNullOrEmpty((Get-EditText $password))) {
            $passwordState = 'empty'
        } else {
            $passwordState = 'filled'
        }
    }
    return @{
        window = $true
        email = $emailState
        password = $passwordState
        codeVisible = [bool]$code
        emailEdit = $email
        passwordEdit = $password
    }
}

function Invoke-FillOnce {
    $snap = Get-LoginSnapshot
    if (-not $snap.window) { return 'no-client' }
    if ($snap.codeVisible -and $snap.password -eq 'missing') { return 'mfa' }
    if ($snap.password -eq 'missing') { return 'no-form' }
    if ($snap.password -eq 'disabled') { return 'busy' }
    $fillEmail = $snap.email -eq 'empty'
    $fillPassword = $snap.password -eq 'empty'
    if (-not $fillEmail -and -not $fillPassword) { return 'present' }

    # 确认登录框在场后才读凭据，用完立即清掉
    $login = Read-SecretBytes
    if (-not $login) { return 'no-login' }
    try {
        if ($fillEmail) {
            $pattern = $snap.emailEdit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
            if ($pattern.Current.IsReadOnly) { return 'failed' }
            $pattern.SetValue($login.UserName)
            Start-Sleep -Milliseconds 300
            $snap = Get-LoginSnapshot
            if (-not $snap.passwordEdit) { return 'failed' }
        }
        if ($snap.password -eq 'empty') {
            $pattern = $snap.passwordEdit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
            if ($pattern.Current.IsReadOnly) { return 'failed' }
            $expectedLength = [Text.Encoding]::Unicode.GetCharCount($login.Bytes)
            $pattern.SetValue([Text.Encoding]::Unicode.GetString($login.Bytes))
            Start-Sleep -Milliseconds 200
            if ((Get-EditText $snap.passwordEdit).Length -ne $expectedLength) { return 'failed' }
        }
    } finally {
        [Array]::Clear($login.Bytes, 0, $login.Bytes.Length)
    }
    return 'filled'
}

function Test-ParentAlive {
    if ($ParentPid -le 0) { return $true }
    try {
        $parent = [Diagnostics.Process]::GetProcessById($ParentPid)
        return -not $parent.HasExited
    } catch {
        return $false
    }
}

switch ($Op) {
    'query' {
        $account = Test-LoginSaved
        if ($null -ne $account) {
            Write-Json @{ saved = $true; account = $account }
        } else {
            Write-Json @{ saved = $false; account = '' }
        }
    }
    'save' {
        # 第一行邮箱，第二行密码的 Base64（空行表示沿用已保存的密码）
        $reader = New-Object IO.StreamReader([Console]::OpenStandardInput(), (New-Object Text.UTF8Encoding $false))
        try {
            $userName = $reader.ReadLine()
            $encoded = $reader.ReadLine()
        } finally {
            $reader.Dispose()
        }
        if ([string]::IsNullOrWhiteSpace($userName)) { throw "登录信息不完整" }
        if ([string]::IsNullOrEmpty($encoded)) {
            $existing = Read-SecretBytes
            if (-not $existing) { throw "还没有保存过密码" }
            $secretBytes = $existing.Bytes
        } else {
            try {
                $plain = [Convert]::FromBase64String($encoded)
            } catch {
                throw "登录信息无法读取"
            }
            $secretBytes = [Text.Encoding]::Convert([Text.Encoding]::UTF8, [Text.Encoding]::Unicode, $plain)
            [Array]::Clear($plain, 0, $plain.Length)
        }
        try {
            Save-Login $userName.Trim() $secretBytes
        } finally {
            [Array]::Clear($secretBytes, 0, $secretBytes.Length)
        }
        Write-Json @{ ok = $true }
    }
    'forget' {
        [void][HaxunCred]::CredDelete($Target, 1, 0)
        Write-Json @{ ok = $true }
    }
    'watch' {
        $last = ''
        while (Test-ParentAlive) {
            try {
                $phase = Invoke-FillOnce
            } catch {
                $phase = 'failed'
            }
            if ($phase -ne $last) {
                Write-Json @{ phase = $phase }
                $last = $phase
            }
            Start-Sleep -Milliseconds $IntervalMs
        }
    }
}
