# DeskVault RDM

一款面向个人运维、开发者与多主机管理场景的一体化桌面远程连接管理工具（Windows 桌面端），基于 **Electron + React + TypeScript + 原生 Windows ActiveX / ConPTY** 构建。

> 直接下载成品：前往右侧 [Releases](https://github.com/Berg-E5/deskvault/releases) 下载：
> - **标准安装版（推荐）**：`DeskVault-RDM-Setup-1.0.0-x64.exe`（支持自定义安装目录、开始菜单/桌面快捷方式与标准卸载）
> - **绿色便携版**：`DeskVault-RDM-Portable-x64.exe`（免安装，拷到 U 盘双击即用）

---

## 核心特性

### 1. 多协议全内嵌
- **RDP（Windows 远程桌面）**：基于原生系统 `mstscax.dll`（`MsRdpClient9`）的独立无边框嵌入宿主，支持动态自适应分辨率、分辨率预设、真全屏、快捷键发送（`Ctrl+Alt+Del` / `Win+R` / `Win+D` / `Alt+Tab`）、一键截图、剪贴板/磁盘/音频映射、NLA、RD Gateway 远程桌面网关，以及通过 SSH 隧道连接内网 RDP。
- **SSH 三合一工作台（FinalShell 风格）**：
  - **左侧实时监控面板**（无需服务端安装任何插件）：CPU 实时曲线、内存 & Swap、实时上下行网速曲线、硬盘各挂载点空间、Top 进程管理（支持结束进程）、端口监听监控、**Docker 容器可视化管理**（启停/重启/查看日志/一键 `exec` 进容器终端）。
  - **底部同屏联动文件管理（SFTP）**：复用同一条 SSH 连接秒开，支持跟随终端 `cd` 目录自动切换、拖拽上传、递归上传/下载整个文件夹、实时传输进度与网速条、内置语法高亮代码编辑器（行号 / `Ctrl+F` 查找替换 / `Ctrl+S` 保存）。
  - **终端交互增强**：6 套主题实时切换、自定义终端背景图与透明度、选中即复制 & 右键粘贴、`Ctrl+F` 终端搜索、导出 `.log` 日志、常用命令片段库、本次命令历史、多终端广播同步输入、SSH 跳板机、**生产环境高危命令拦截二次确认**、断线自动重连。
- **独立双栏 SFTP**：左侧本地 Windows 盘符与目录 + 右侧远程 SFTP 目录，支持一键互传与文件夹递归传输。
- **VNC 远程桌面**：内置本地认证 WebSocket↔TCP 桥接与 `noVNC` Canvas 渲染，支持缩放、只读、发送 `Ctrl+Alt+Del` 与 SSH 隧道。
- **隔离 Web 网页会话**：基于 Electron 独立 `<webview>` 沙盒，支持单会话隔离 Cookie/缓存、独立 HTTP/SOCKS 代理、忽略自签名证书与自动填充登录凭据。
- **Telnet & 本地终端**：内置 RFC 854 Telnet 客户端，以及基于 Windows 原生 ConPTY（`CreatePseudoConsole`）的本地 **PowerShell / CMD / WSL / Git Bash** 标签页。

### 2. 安全存储与多端同步
- **本地加密 SQLite 数据库**：默认使用 Windows DPAPI + `AES-256-GCM` 本地加密免密直启，也可随时在设置中开启/修改/关闭自定义主密码（`scrypt` + `AES-256-GCM` 全库重加密）。
- **凭据库与多级目录继承**：支持集中管理可复用账号/密码/SSH 私钥，支持文件夹级凭据供下属主机自动继承；内置 16 位强密码生成器与复制密码后自动清空剪贴板。
- **WebDAV 加密云同步 & 本地自动备份**：支持坚果云 / Nextcloud / Alist 等 WebDAV 手动与自动静默同步，内置定时本地快照与一键还原。
- **个人操作审计日志**：本地记录最近 500 条连接、批量脚本、远程文件编辑、Docker 操作与同步日志。

### 3. 效率工具与多工具迁移
- **工作台效率**：顶部快速连接栏、左侧树折叠/拖拽调宽/拖拽分组、环境色标（生产/测试/业务等）、多屏独立窗口弹出、单屏/左右/上下/四宫格分屏、标签拖拽排序与右键菜单、`Ctrl+P` 全局命令面板、系统托盘常驻直连。
- **内置运维工具箱**：SSH 端口转发管理器（`-L` 本地 / `-R` 远程 / `-D` SOCKS5 代理）、多主机并行批量脚本执行器、持续 Ping 实时延迟曲线图、Traceroute 路由追踪、局域网主机自动扫描发现、Wake-on-LAN 远程唤醒。
- **导入 / 导出**：支持导入 **Devolutions RDM (`.rdm`)、FinalShell (`.json`)、Xshell (`.xsh`)、MobaXterm (`.mxtsessions`)、CSV、JSON**，以及导出带独立口令保护的 **`.dvault` AES-256 加密备份包**。

---

## 本地开发与构建

### 环境要求
- Windows 10 / 11 (x64)
- Node.js 20+（无需安装 Visual Studio C++ Build Tools，原生 `RdpHost.exe` 与 `PtyHost.exe` 直接调用 Windows 自带的 `.NET Framework 4.x` `csc.exe` 编译）

### 安装与运行
```bash
# 安装依赖
npm install

# 编译原生 RDP / ConPTY 宿主 + 主进程 + 前端
npm run build

# 启动桌面端
npm start
```

### 打包 Windows 安装版与绿色便携版
```bash
npm run pack:win
```
打包产物位于：
- 安装版：`release/DeskVault-RDM-Setup-1.0.0-x64.exe`
- 便携版：`release/DeskVault-RDM-Portable-x64.exe`

---

## 目录结构

```text
├── electron/               # Electron 主进程、预加载脚本与后端服务
│   └── services/           # 加密库、RDP/SSH/VNC/Telnet/ConPTY、端口转发、WebDAV、导入导出
├── native/
│   ├── rdp-host/           # Windows 原生 MsRdpClient9 ActiveX 嵌入宿主 (C#)
│   └── pty-host/           # Windows 原生 ConPTY 伪终端宿主 (C#)
├── shared/                 # 主进程与渲染进程共享 TypeScript 类型定义
├── src/                    # React + TypeScript + Tailwind CSS 前端界面
└── build/                  # 应用图标资源
```

## License

[MIT](./LICENSE)
