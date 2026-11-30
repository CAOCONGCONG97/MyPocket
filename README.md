# remind — 私人口袋

安装后的显示名是**私人口袋**（仓库目录仍是 remind）。离线托盘常驻：到达设定工作时长后，在**所有显示器**上全屏遮罩强制休息；另有认证器、密码工具箱和备忘录。无网络、无账号，界面仅中文。

技术栈：**Electron + TypeScript**（electron-vite）。

## 功能

- **触发模式**：固定间隔，或累计会话时长（锁屏 / 睡眠 / 休眠暂停累计）
- **强制遮罩**：多显示器全屏置顶 + 倒计时；结束后须点「继续工作」；休息中轮换放松提示
- **休息前提醒**：到期前右下角轻提醒（默认可配提前 2 分钟）；可密码延长本段 15/30 分钟
- **本段再延长**：托盘菜单确认延长当前工作段
- **托盘状态**：悬停/菜单显示距下次休息或休息剩余
- **紧急跳过**：同一套本地紧急密码可跳过休息 / 取消关机（无每日次数限制）
- **首次运行**：强制非空紧急密码 + 三步引导（模式 / 时长 / 是否关机）
- **托盘**：私人口袋…、认证器…、密码工具箱…、备忘录…、立即休息、本段再延长、关于、退出。首页是认证器、密码工具箱、备忘录、设置提醒，另有一个「备份」按钮
- **本机认证器**（同进程）：扫屏/图片/`otpauth` URI / Base32 绑定 TOTP；实时 6 位码；导出二维码与密钥；`safeStorage` 加密落盘（与休息设置分文件）
- **密码工具箱**（同进程）：网站名、网址、可选端口、账号、密码、说明，可归入分组（如工作、个人）。可新建、改名、删除分组；删除分组只把条目改为未分组，不删密码。列表可按分组筛选，也可看全部。默认遮住密码，点击显示约 15 秒后重新遮住；复制密码约 30 秒后只清除自己写入的剪贴板内容。网址可点击并用系统浏览器打开。添加时可生成密码（长度、是否含符号）。同一网址和账号已存在时会提示，仍可保存。按网站名、网址、端口、说明、账号搜索。用同一套紧急密码解锁。Windows 锁屏、睡眠以及默认空闲 5 分钟后自动锁定。删除和导出需确认。导出为 v1 加密备份（含分组和端口），可用同一紧急密码导入；默认没有明文导出，也不上云。忘记紧急密码无法恢复条目。
- **本机备忘录**：标题和正文，可搜索，可置顶，待办或已完成。分组与密码箱共用，也可以不分组。只存在本机，不做云同步。
- **剪贴板**：记住最近 50 条复制的文字，点击可再复制，可清空。只存本机纯文本。密码箱复制的密码不记入。
- **首页**：休息卡片显示距下次休息的时间，密码箱卡片显示已锁定或已解锁。主窗口记住大小和位置。
- **开机自启**：默认开启（可在设置关闭）
- **可选自动关机**：每日定时；右下角提前提醒；可取消（仅本次/当天）或推迟 15/30 分钟

## 环境要求

- **Windows 11**（目标平台；其它系统可开发/跑单测，但关机与自启为 stub 或受限）
- Node.js **20+**（开发与打包）

## 安装依赖

```bash
cd remind
npm install
```

## 开发运行

```bash
npm run dev
```

首次启动会弹出「设置紧急密码」窗口；设好后托盘出现图标（注意 Win11 托盘溢出区）。

## 测试

```bash
npm test
```

核心休息引擎与密码哈希为纯 TS，可在任意平台跑通。

## 打包（Windows 安装包）

在仓库根目录（需 Windows + Node 20+）：

```bash
npm install
npm run pack:win
```

`pack:win` = `electron-vite build` + `electron-builder --win --x64`。

### 产物（`release/`）

| 文件 | 说明 |
|------|------|
| `remind-0.1.16-setup.exe` | **NSIS 安装程序**（可双击安装，可选目录、桌面/开始菜单快捷方式） |
| `remind-0.1.16-portable.exe` | 便携版（解压即用，不写安装向导） |

国内若下载 electron-builder 二进制慢，可先设：

```powershell
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
$env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'
$env:CSC_IDENTITY_AUTO_DISCOVERY='false'   # 跳过代码签名
npm run pack:win
```

### 安装与已知限制

1. 双击 `remind-*-setup.exe` → 选安装目录 → 完成。
2. **未做代码签名**：SmartScreen / 杀软可能提示「未知发布者」，选「仍要运行 / 更多信息」即可。
3. 首次启动仍会要求设置紧急密码，然后出现系统托盘图标（注意 Win11 托盘溢出区）。

## 紧急密码

- **首次**：强制非空，不可跳过
- **修改**：托盘 → 私人口袋… → 休息设置 → 填写「紧急密码」与确认（留空表示不改）
- 用途：休息遮罩「紧急退出」、关机提醒「取消关机」、密码工具箱解锁与备份加解密
- 说明：休息场景只做本地 scrypt 哈希校验，防「一时手痒」，**不是**防专业破解。密码工具箱另用这套密码派生密钥加密条目，忘记后无法找回
- 修改密码时若保险库里已有条目，需先打开密码工具箱并解锁，否则会拒绝修改，避免新密码打不开旧数据。忘记密码可在锁定页放弃保险库（数据删除）后再重设

## 托盘用法

| 菜单 | 作用 |
|------|------|
| 私人口袋… | 打开首页；再进休息设置改触发模式、时长、密码、自启、关机 |
| 认证器… | 打开本机 TOTP 认证器 |
| 密码工具箱… | 打开本机密码保险库（紧急密码解锁） |
| 备忘录… | 打开本机备忘录（置顶、待办/已完成） |
| 立即休息 | 立刻进入全屏休息倒计时 |
| 关于 | 版本与已知限制 |
| 退出 | 结束进程 |

## 默认建议值（可改）

| 项 | 默认 |
|----|------|
| 触发模式 | 固定间隔 |
| 工作间隔 | 60 分钟 |
| 休息时长 | 5 分钟 |
| 开机自启 | 开 |
| 每日自动关机 | 关 |
| 关机时刻 | 23:30 |
| 关机前提醒 | 提前 5 分钟 |

## Win11 能力边界（诚实说明）

- 遮罩使用置顶窗口覆盖普通应用；**无法**盖住 UAC / 安全桌面。
- 部分**独占全屏游戏**或其它更高 TopMost 窗口可能压过遮罩。
- 锁屏 / 睡眠依赖 Electron `powerMonitor`（`lock-screen` / `suspend` 等）；快速用户切换等边界需自行留意。
- 关机调用 `shutdown /s /t 0 /f`；取消须在真正执行前完成（本应用在到点前用密码取消）。
- 开机自启写入 `HKCU\...\Run`（值名 `私人口袋`）并调用 `app.setLoginItemSettings`。启动时会删掉旧的 `RemindForcedRest`、`remind` 等启动项，避免留下两条。**请使用 setup 安装版**。便携版解压在 Temp，旧逻辑会把自启指到临时目录，重启后失效。
- Win11 若仍不自启：打开「设置 → 应用 → 启动」，确认「私人口袋」为开。

## 云端备份接口

客户端在首页点「备份」后填写 **HTTPS** 服务器地址、访问令牌和备份密码。点「立即备份」时，本机把休息与关机设置、认证器密钥、密码库内层密文、备忘录打成一个包，用备份密码做 AES-256-GCM 后再上传。不会自动同步。服务器只保存这一份密文，不要尝试解密，也不要记录请求体。备份里缺了某一类时，恢复不会把本机这一类清空。

备份密码和紧急密码不是同一个。忘记备份密码则无法恢复。

地址只写源站，例如 `https://backup.example.com`。客户端固定请求：

`https://<你的主机>/pocket/backup`

| 动作 | 方法 | 头 | 正文 |
|------|------|----|------|
| 上传（覆盖这一份） | `PUT` | `Authorization: Bearer <访问令牌>`、`Content-Type: application/json` | 密文 JSON（`app` 为 `remind-pocket-cloud`） |
| 下载 | `GET` | `Authorization: Bearer <访问令牌>` | 无。成功时返回同一份密文 JSON |
| 还没有备份 | `GET` | 同上 | 响应 `404` |

令牌不匹配时返回 `401`。不要把令牌、备份密码或真实域名写进仓库。

最小示例（令牌来自环境变量 `POCKET_TOKEN`，密文只落一个文件）：

```js
const http = require('http')
const fs = require('fs')
const file = process.env.POCKET_FILE || './pocket-backup.json'
const token = process.env.POCKET_TOKEN || ''
http.createServer((req, res) => {
  const header = req.headers.authorization || ''
  if (header !== `Bearer ${token}` || !token) {
    res.writeHead(401)
    res.end()
    return
  }
  if (req.url !== '/pocket/backup') {
    res.writeHead(404)
    res.end()
    return
  }
  if (req.method === 'PUT') {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      fs.writeFileSync(file, Buffer.concat(chunks))
      res.writeHead(204)
      res.end()
    })
    return
  }
  if (req.method === 'GET') {
    if (!fs.existsSync(file)) {
      res.writeHead(404)
      res.end()
      return
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    fs.createReadStream(file).pipe(res)
    return
  }
  res.writeHead(405)
  res.end()
}).listen(8787)
```

Nginx 也可以只做 TLS 和令牌校验，再用 `proxy_pass` 转到上面这种只存一个文件的进程。不要在访问日志里记录请求体。

## 许可

Apache License 2.0 — 见 `LICENSE`。

## 仓库

https://github.com/CAOCONGCONG97/remind
