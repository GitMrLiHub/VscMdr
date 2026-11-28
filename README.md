# VscMdr

VscMdr 0.4.0 是基于本机 VS Code 的 Markdown 只读阅读工具：一个专用阅读窗口、多文档标签，提供大纲、查找、导航、阅读位置和偏好保存。默认加载微软官方简体中文语言包，离线首次启动即可显示中文；联网后仅自动检查更新中文语言包。阅读操作整合到窗口标题栏，菜单入口使用齿轮图标。支持复用便携版 VS Code，通过参数将阅读器数据保存在本项目目录。

启动入口使用小型 Windows 原生 EXE，阅读扩展复用 VS Code 的运行环境。发行包不含 .NET、SQLite、Node.js 或另一个 VS Code；没有自有后台协调服务。体积只作统计，不设目标或硬上限。

## 打开 Markdown

下载 [VscMdr 0.4.0 Windows x64 构建包](https://github.com/GitMrLiHub/VscMdr/raw/refs/heads/main/dist/VscMdr-0.4.0-win-x64.zip)，完整解压后运行。ZIP 为本版本经过关键验证的交付包，大小和 SHA-256 见 [发行包核验记录](docs/verification/v0.4.0/critical/artifacts.json)。

完整解压发行包，双击 `VscMdr.exe`，点击标题栏的文件夹图标或按 Ctrl+O。起始页也提供“打开文件”。也可将 Markdown 拖到 EXE，或从 PowerShell 执行：

~~~powershell
& './dist/VscMdr-0.4.0-win-x64/VscMdr.exe' --data-dir './data' --open './README.md'
~~~

需要本机有 VS Code **1.148.0 或更新版本**，支持 Code.exe 旁已有 `data` 的便携版。首次自动探测失败会显示文件选择对话框。`--data-dir ./data` 使用项目内的数据目录，启动器只为子进程设置便携根目录，原便携版的配置和扩展不被加载或改写。

支持 `.md`、`.markdown`、`.mkd`、中文和空格路径。保留基础 Markdown、表格、安全 HTML、本地图片、代码高亮与复制；公式显示为文字，Mermaid 显示为代码。

完整操作、文件打开方式、编码恢复和更新方法见 [使用说明](USAGE.md)。

0.4.0 加入程序及 Markdown 文件图标、自动大文档模式和可收起的左侧大纲栏；专用阅读窗口隐藏受限模式横幅和文件信任提示。大文件首期支持有界的 64 MiB 文档，具体结构预算见使用说明。

设为双击 Markdown 时的默认应用：点击标题栏**齿轮菜单 → 设为默认打开方式…**，再在 Windows 设置中选择 VscMdr。登记会沿用当前阅读数据目录，也支持命令行 `--set-default`。

## 开发与验证

开发机需要 Node.js 22.12+、Visual Studio Build Tools 的 C++ 桌面工作负载及 Windows SDK。用户运行发行包无需这些开发工具。

在仓库根目录执行：

~~~powershell
npm --prefix prototype ci
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1 -Zip
npm --prefix prototype run test:critical
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/build-launcher.ps1 -TestRegistration
$env:VSCMDR_TEST_CODE = 'C:/实际安装目录/Microsoft VS Code/Code.exe'
node tests/polish.cjs
~~~

打包生成 `dist/VscMdr-0.4.0-win-x64/` 和 ZIP。清单记录逐文件哈希和真实大小；发布检查验证白名单及 EXE 系统依赖，不检查体积上限。首次构建下载固定版本的官方语言包并校验 SHA-256，后续使用 `.tools/language-packs` 缓存；发行包运行时无需为初次汉化联网。开发扩展说明见 [prototype/README.md](prototype/README.md)。便携隔离检查执行 `node tests/portable.cjs`；中文界面及语言包保留检查执行 `node tests/locale.cjs`；旧工具栏升级回归执行 `node tests/header.cjs`。

实机检查使用系统临时目录，检查冷、热启动、普通 VS Code 隔离、阅读交互和重启后的持久化。成功后清理自己创建的环境，不结束用户窗口。

0.4.0 已通过 29 项关键回归，包括真实 VS Code 中的 64 MiB 文档展示和刷新取消。本轮按要求未执行全面测试，范围和结果见 [实现与关键验证说明](docs/VscMdr_阅读完善实现说明_v0.4.0.md)。

## 设计与实现资料

- [0.4.0 阅读完善实现与关键验证](docs/VscMdr_阅读完善实现说明_v0.4.0.md)：当前功能、使用方法、关键检查及大文件范围。
- [0.4.0 开发方案及实现范围](docs/VscMdr_下一阶段完善开发方案_v0.4.md)：文件图标、大文件打开、受限模式提示处理及左侧大纲收展。
- [文档导航](docs/README.md)：当前使用说明、实现记录及历史设计资料。
- [默认打开方式登记与验证说明](docs/VscMdr_默认打开方式实现说明_v0.3.7.md)
- [0.3.6 代码审查与修复报告](docs/VscMdr_代码审查与修复报告_v0.3.6.md)
- [默认中文与语言包自动更新说明](docs/VscMdr_默认中文与语言包自动更新_v0.3.5.md)
- [旧工具栏残留与扩展升级修复](docs/VscMdr_旧工具栏残留修复说明_v0.3.3.md)
- [原生标题栏整合实现与验证](docs/VscMdr_原标题栏整合说明_v0.3.2.md)
- [自定义数据目录与便携版兼容说明](docs/VscMdr_便携数据目录兼容说明_v0.3.1.md)
- [轻量封装编码与验证报告](docs/VscMdr_轻量封装编码与验证报告_v0.3.md)
- [轻量封装瘦身方案 v0.3](docs/VscMdr_轻量封装瘦身方案_v0.3.md)：按用户最新指示取消体积限制。
- [开发需求总纲](docs/VscMdr_开发需求总纲_v1.0.md)
- [产品构想](docs/VscMdr%20产品构想与总体设计思路文档.md)
- [分步骤开发大纲](docs/VscMdr_分步骤开发大纲_v1.0.md)
- [0.2.0 实现与验证记录](docs/VscMdr_R1_编码实现与验证报告.md)
- [0.2.0 编码方案](docs/VscMdr_独立打开与阅读交互编码实现方案_v0.2.md)
- [早期原型方案](docs/VscMdr_原型开发编码方案_v0.1.md)

旧 Host 和协议源码以小型 [历史归档](docs/history/VscMdr-0.2-retired-source.zip) 保留，不再参与构建。旧 SDK、编译目录及已结束测试环境可通过 `scripts/clean-legacy.ps1` 预览清理，核对后加 `-Execute`；用户状态和测试用 VS Code 程序不在清理范围。
