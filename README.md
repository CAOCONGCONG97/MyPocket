# 私人口袋 MyPocket

私人口袋是装在 Windows 上的本地工具。它在托盘里常驻，到了设定的工作时长会在所有显示器上盖住屏幕，提醒你休息。也可以到点关机。另外带认证器、密码库、备忘录、剪贴板历史和开发工具箱。数据在本机，云备份是你自己点一次才上传，而且只上传密文。

仓库：https://github.com/CAOCONGCONG97/MyPocket

## 功能

### 休息提醒与每日关机

- 固定间隔或累计时长。累计时长在锁屏、睡眠时暂停。
- 休息前先出轻提醒，到点后全屏遮罩。可以用紧急密码跳过，或把这一段再延长。
- 遮罩铺满每块屏，连任务栏一起盖住，并切到前台接管键盘。休息期间每秒复查一次，被别的窗口挡住或抢走焦点会拉回来。
- 休息提醒有总开关。关掉以后不弹休息提醒，也不锁屏。
- 每日关机单独开关。到点前提醒，可以用紧急密码取消这一次、取消当天，或推迟。
- 开机自启可选。请用安装版；便携版解压在临时目录时，自启不可靠。

### 认证器

本机 TOTP。可以扫屏、框选、从图片识别，或粘贴 otpauth 和 Base32 密钥。密钥只存在这台电脑上。每个账号可以设为默认，托盘右键「复制验证码」会复制默认账号当前的动态码。这次复制不进剪贴板历史，大约 30 秒后如果剪贴板里还是这个码就清掉。

### 首页时钟与小组件

首页顶部显示实时大时钟和日期（含农历）。下方有「倒计时」与「日历」两张小卡片：倒计时可自定义标题和目标时间，保存在本机；日历显示当月格子并高亮今天。

### 安全助手快捷键填写

默认关闭。在首页「安全助手」里保存公司邮箱和账号密码，并打开「允许快捷键填写」。不会常驻后台扫描。

- 默认快捷键 `Ctrl+Shift+I`。设置页点「填写快捷键」输入框后直接按下新组合键即可录制。按下后约 30 秒内每 1.5 秒尝试填写邮箱、密码和认证器动态验证码，到时自动停；托盘也有「填写安全助手」菜单。不会替你点登录。
- 「允许快捷键填写」只表示快捷键是否生效，并不等于一直扫描。
- 只填写装在 `C:\Program Files\HaxunVPN\haxun-ui.exe`、标题为「超拼iOA零信任」的窗口（客户端窗口标题未改，以免填错）。邮箱和密码在 Windows 凭据管理器（`HaxunVPN/login`），不进密码库。
- 填写由安装目录里的内置助手 `haxun-fill.exe` 完成。

### 密码库

用紧急密码解锁。条目和分组都加密后落在本机。忘记紧急密码就打不开。

### 备忘录

待办和已完成，可以置顶。分组和密码库共用。备忘录正文在本机。

正文是富文本：加粗、斜体、下划线、删除线、两级标题、有序和无序列表、待办勾选、引用、行内代码和代码块、链接、几种预设文字颜色和高亮、分割线。Ctrl+B / I / U 可用，Ctrl+Shift+V 粘贴为纯文本，Ctrl+点击链接用系统浏览器打开。从网页或 Word 粘贴会保留基本格式，样式、脚本和远程图片会被去掉。截图可以直接粘贴，每张压缩到 1 MB 以内，图片存在备忘录文件和云备份里，会让备份变大。正文以结构化文档保存，读写和恢复备份时都按白名单清洗。旧的纯文本备忘录照常显示，保存一次后转成富文本。

### 剪贴板

记住最近复制的文字和图片，方便再贴回去。只留在本机，不上传。

### 开发工具箱

JSON 编辑、JWT、文本对比、编码、密码和加密小工具、时间戳、Java 异常栈。异常栈能看 Spring 启动失败，并标出可能的业务代码位置。工具箱里的内容不进入云备份。

### 加密云备份

首页入口「备份」里手动上传或恢复。一份备份包含休息与关机设置、认证器、密码库、备忘录。备份密码和紧急密码不是同一个。服务器只保存密文。

## 安装

安装包文件名是 `私人口袋-<版本>-setup.exe`。双击后可选安装目录，并创建桌面和开始菜单快捷方式。程序名是「私人口袋」。

从旧版升级时，如果新的数据目录还是空的，启动时会把原来的设置、认证器、密码库、备忘录和备份连接复制过去，不会清空你已经在用的新数据。

## 开发与打包

需要 Node.js。在仓库根目录：

```powershell
npm install
npm run dev
npm test
npm run pack:win
```

`npm run dev` 启动开发窗口。`npm test` 跑单元测试。`npm run e2e:overlay` 会在每块屏上弹出几秒休息遮罩再自动收起，检查铺满、置顶和前台焦点。`npm run e2e:haxun` 用仿造的登录窗口跑一遍自动填写，只用临时凭据条目和假账号。`npm run pack:win` 打出 64 位安装包和便携版，文件在 `release/`：

- `私人口袋-<版本>-setup.exe`
- `私人口袋-<版本>-portable.exe`

## 云备份服务端

客户端要求服务器地址是 HTTPS。不要把真实域名、访问令牌或备份密码写进仓库。地址只填源站，例如 `https://backup.example.com`。客户端固定请求：

`https://<你的主机>/pocket/backup`

| 动作 | 方法 | 请求头 | 正文 |
|------|------|--------|------|
| 上传，覆盖这一份 | `PUT` | `Authorization: Bearer <访问令牌>`，`Content-Type: application/json` | 密文 JSON，`app` 为 `mypocket-cloud` |
| 下载 | `GET` | `Authorization: Bearer <访问令牌>` | 无。成功时返回同一份密文 |
| 还没有备份 | `GET` | 同上 | 响应 `404` |
| 令牌不对 | 任意 | 同上 | 响应 `401` |

服务端不要解密，也不要在访问日志里记录请求体。下面是只存一个文件的示例，令牌从环境变量 `POCKET_TOKEN` 读取：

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

前面可以加一层只做 TLS 和令牌校验的反向代理，再转到这个进程。

## 隐私与安全

- 休息设置、认证器密钥、密码库、备忘录、剪贴板和开发工具箱草稿都在本机。
- 密码库和云备份用备份或紧急密码做 AES-256-GCM，文件里没有口令明文。
- 云备份不会自动上传。不填服务器就不会发出数据。
- 紧急密码只在本机校验。忘记紧急密码无法打开密码库。忘记备份密码无法恢复那一份云备份。
- 全屏休息盖不住 UAC 和安全桌面，也可能盖不住独占全屏的游戏。
- 关机用系统的关机命令。取消要在真正关机之前完成。

## 许可

Apache License 2.0，见 `LICENSE`。
