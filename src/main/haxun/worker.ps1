# 超拼 iOA 登录框自动填写。邮箱和密码只进出 Windows 凭据管理器。
# 阶段判断与 src/shared/haxun-autofill.ts 的 planFill 一致：不填动态验证码，不点击登录。
param(
    [Parameter(Mandatory = $true)][ValidateSet('query', 'save', 'forget', 'watch')][string]$Op,
    [Parameter(Mandatory = $true)][string]$Target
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
    public static IntPtr FindRender(uint pid) {
        IntPtr found = IntPtr.Zero;
        EnumWindows((h, l) => {
            uint windowPid;
            GetWindowThreadProcessId(h, out windowPid);
            if (windowPid != pid || !IsWindowVisible(h)) return true;
            var cls = new StringBuilder(256);
            GetClassName(h, cls, cls.Capacity);
            if (cls.ToString() != "WailsWebviewWindow") return true;
            EnumChildWindows(h, (ch, l2) => {
                var childCls = new StringBuilder(256);
                GetClassName(ch, childCls, childCls.Capacity);
                if (childCls.ToString() == "Chrome_RenderWidgetHostHWND") found = ch;
                return true;
            }, IntPtr.Zero);
            return found == IntPtr.Zero;
        }, IntPtr.Zero);
        return found;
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

function Save-Login([string]$userName, [string]$secret) {
    $bytes = [Text.Encoding]::Unicode.GetBytes($secret)
    $blob = [Runtime.InteropServices.Marshal]::AllocHGlobal($bytes.Length)
    try {
        [Runtime.InteropServices.Marshal]::Copy($bytes, 0, $blob, $bytes.Length)
        $cred = New-Object HaxunCred+CREDENTIAL
        $cred.Type = 1
        $cred.TargetName = $Target
        $cred.UserName = $userName
        $cred.Comment = "超拼iOA零信任登录"
        $cred.CredentialBlobSize = [uint32]$bytes.Length
        $cred.CredentialBlob = $blob
        $cred.Persist = 2
        $ok = [HaxunCred]::CredWrite([ref]$cred, 0)
        if (-not $ok) {
            throw "写入凭据管理器失败"
        }
    } finally {
        $blank = New-Object byte[] $bytes.Length
        [Runtime.InteropServices.Marshal]::Copy($blank, 0, $blob, $blank.Length)
        [Array]::Clear($bytes, 0, $bytes.Length)
        [Runtime.InteropServices.Marshal]::FreeHGlobal($blob)
    }
}

function Read-Login {
    $ptr = [IntPtr]::Zero
    $ok = [HaxunCred]::CredRead($Target, 1, 0, [ref]$ptr)
    if (-not $ok -or $ptr -eq [IntPtr]::Zero) { return $null }
    try {
        $cred = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][HaxunCred+CREDENTIAL])
        $secret = ""
        if ($cred.CredentialBlobSize -gt 0 -and $cred.CredentialBlob -ne [IntPtr]::Zero) {
            $raw = New-Object byte[] $cred.CredentialBlobSize
            [Runtime.InteropServices.Marshal]::Copy($cred.CredentialBlob, $raw, 0, $raw.Length)
            $secret = [Text.Encoding]::Unicode.GetString($raw)
            [Array]::Clear($raw, 0, $raw.Length)
        }
        if ([string]::IsNullOrEmpty($secret)) { return $null }
        return @{ UserName = [string]$cred.UserName; Secret = $secret }
    } finally {
        [HaxunCred]::CredFree($ptr)
    }
}

function Remove-Login {
    [void][HaxunCred]::CredDelete($Target, 1, 0)
}

function Read-StdinObject {
    $reader = New-Object IO.StreamReader([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)
    try {
        $text = $reader.ReadToEnd()
    } finally {
        $reader.Dispose()
    }
    if ([string]::IsNullOrWhiteSpace($text)) { throw "没有收到登录信息" }
    try {
        return $text | ConvertFrom-Json
    } catch {
        throw "登录信息无法读取"
    }
}

function Get-EditText($edit) {
    $pattern = $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    return [string]$pattern.Current.Value
}

function Set-EditValue($edit, [string]$value) {
    $pattern = $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    if ($pattern.Current.IsReadOnly) { return $false }
    $pattern.SetValue($value)
    return $true
}

function Get-LoginSnapshot {
    $process = Get-Process -Name "haxun-ui" -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $process) {
        return @{ window = $false; email = 'missing'; password = 'missing'; codeVisible = $false }
    }
    $render = [HaxunWindow]::FindRender([uint32]$process.Id)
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
            "账号密码" { $password = $edit }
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
    $login = Read-Login
    $snap = Get-LoginSnapshot
    if (-not $login) { return 'no-login' }
    if (-not $snap.window) { return 'no-client' }
    if ($snap.codeVisible -and $snap.password -eq 'missing') { return 'mfa' }
    if ($snap.password -eq 'missing') { return 'no-form' }
    if ($snap.password -eq 'disabled') { return 'busy' }
    $fillEmail = $snap.email -eq 'empty'
    $fillPassword = $snap.password -eq 'empty'
    if (-not $fillEmail -and -not $fillPassword) { return 'present' }
    if ($fillEmail) {
        if (-not (Set-EditValue $snap.emailEdit $login.UserName)) { return 'failed' }
        Start-Sleep -Milliseconds 300
        $snap = Get-LoginSnapshot
        if (-not $snap.passwordEdit) { return 'failed' }
    }
    if ($snap.password -eq 'empty') {
        if (-not (Set-EditValue $snap.passwordEdit $login.Secret)) { return 'failed' }
        Start-Sleep -Milliseconds 200
        $shown = Get-EditText $snap.passwordEdit
        if ($shown.Length -ne $login.Secret.Length) { return 'failed' }
    }
    return 'filled'
}

switch ($Op) {
    'query' {
        $login = Read-Login
        if ($login) {
            Write-Json @{ saved = $true; account = $login.UserName }
        } else {
            Write-Json @{ saved = $false; account = '' }
        }
    }
    'save' {
        $inputObject = Read-StdinObject
        $userName = [string]$inputObject.account
        $secret = [string]$inputObject.password
        if ([string]::IsNullOrWhiteSpace($userName)) { throw "登录信息不完整" }
        if ([string]::IsNullOrEmpty($secret)) {
            if ($inputObject.keepPassword -ne $true) { throw "登录信息不完整" }
            $existing = Read-Login
            if (-not $existing) { throw "还没有保存过密码" }
            $secret = $existing.Secret
        }
        Save-Login $userName $secret
        Write-Json @{ ok = $true }
    }
    'forget' {
        Remove-Login
        Write-Json @{ ok = $true }
    }
    'watch' {
        $last = ''
        while ($true) {
            try {
                $phase = Invoke-FillOnce
            } catch {
                $phase = 'failed'
            }
            if ($phase -ne $last) {
                Write-Json @{ phase = $phase }
                $last = $phase
            }
            Start-Sleep -Milliseconds 1200
        }
    }
}
