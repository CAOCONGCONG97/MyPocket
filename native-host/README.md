# 私人口袋原生宿主

这是 0.1.98 的省内存宿主草稿：托盘和计时在 Rust 进程里，首页和工具页继续用原来的 HTML/CSS。

窗口全部关掉后会拆掉 WebView2，托盘进程留下。强制休息改走原生置顶窗。

开发运行前先在仓库根目录构建页面，再启动宿主。数据默认写到 `%LOCALAPPDATA%\mypocket-native`，也可用 `MYPOCKET_DATA_DIR` 指向副本。不要指向正在使用的 `%APPDATA%\mypocket`，也不要覆盖 `D:\mypocket`。

```
npx electron-vite build
cargo build --manifest-path native-host/Cargo.toml
```

开机自启仍留给现有 0.1.98，新宿主不会改 `D:\mypocket` 那一项。
