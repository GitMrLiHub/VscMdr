# VscMdR 阅读扩展 0.5.2

本目录包含单窗口 Markdown 只读扩展和阅读页面。Windows 入口由上级 `launcher` 的原生 EXE 提供，运行方法见 [使用说明](../USAGE.md)。

0.5.2 将正文表格的纵向 overscroll 恢复为 auto；横向保持 contain，展开表格保持双轴 contain。`node tests/table-scroll.cjs` 在仓库根目录使用真实 Chromium 滚轮输入验证滚动行为。

0.5.1 修复键盘阅读焦点、图片查看、刷新取消后的旧正文操作和设置输入校验，补齐小文档的首屏显示计时。`npm test` 运行完整代码测试，`node tests/experience.cjs` 在仓库根目录验证实际阅读体验。

0.5.0 实现图片查看层、代码默认及单块换行、字号与章节快捷命令、表格展开与 TSV 复制、提示块及脚注。新增页面提交确认和 v2 状态迁移；版本概要与关键验证记录见项目根目录 [CHANGELOG.md](../CHANGELOG.md)。

保留大纲、查找、导航、位置记忆、偏好、最近阅读、编码恢复和自动刷新。公式、Mermaid 渲染暂缓；Host、命名管道、SQLite、专用拖放和跨窗口协调已移除。

0.3.2 使用 `editor/title` 菜单贡献和 `workbench.editor.editorActionsLocation: "titleBar"` 将操作放到 VS Code 窗口标题栏。正文不再包含重复的操作条；设置和最近记录通过原生阅读菜单进入。

0.3.3 修复已有 profile 的扩展登记仍指向 0.3.1、导致旧正文工具栏继续出现的问题。启动器在更新时备份旧扩展登记，由 VS Code 重建登记；沿用原阅读偏好。回归方法为 `node tests/header.cjs`。

0.3.4 将标题栏“阅读菜单”的书本图标改为三横线菜单图标。只调整图标，不变更阅读设置的配置版本。

0.3.5 内置官方简体中文语言包并默认以 `zh-cn` 启动。`language-updates.ts` 在专用环境内定期调用 VS Code 安装命令，仅检查中文语言包；成功间隔 24 小时，失败约 1 小时后重试。全局扩展自动更新及 VS Code 更新仍关闭。默认布局配置版本保持 0.3.3，避免为语言功能重置阅读布局。

0.3.6 将阅读菜单改为齿轮图标，并修复打开请求竞争、大纲宽度、查找定位、资源告警、损坏中文缓存及状态容量等问题。

0.3.7 在齿轮菜单加入“设为默认打开方式…”。`system-integration.ts` 使用当前启动器和数据目录调用 `--set-default`；原生入口登记当前用户的默认应用能力并打开 Windows 设置，由系统完成最终选择。注册表隔离回归可运行 `scripts/build-launcher.ps1 -TestRegistration`。

0.4.2 将界面、EXE、发行包和当前文档统一更名为 VscMdR。扩展 ID、命令 ID、默认数据目录和 Windows 登记标识继续沿用，旧默认标题自动迁移，自定义标题与阅读偏好保留。

## 构建和启动

0.4.0 增加应用和 Markdown 图标、大文档自动模式、整栏大纲收展、中文查找和最近记录管理。专用界面的提示及图标配置通过独立迁移标记更新，保留既有阅读偏好。

0.4.1 将有界读取、解码和 Markdown 解析放入可复用的 Worker，与 Webview 创建并行；大输出按页面请求分批传输，首次打开可先显示部分正文，刷新及位置恢复保留完整提交。

在仓库根目录执行：

~~~powershell
npm --prefix prototype ci
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1 -Zip
powershell.exe -NoProfile -ExecutionPolicy Bypass -File prototype/scripts/start.ps1 -CodePath 'C:/实际目录/Microsoft VS Code/Code.exe' -FilePath './README.md'
~~~

开发入口也通过同一个原生启动器运行，默认把 profile 放在项目根目录的 `data` 中，可用 `-DataDirectory` 调整。支持便携 VS Code，子进程的便携根目录由启动器显式指定。修改代码后重新打包，关闭旧阅读窗口再启动，避免覆盖已经加载的扩展。

## 验证

先构建发行包，再执行：

~~~powershell
npm --prefix prototype run test:enhancements
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/build-launcher.ps1 -TestRegistration
$env:VSCMDR_TEST_CODE = 'C:/实际目录/Microsoft VS Code/Code.exe'
node tests/enhancements.cjs
~~~

`test:enhancements` 验证新渲染器、v2 迁移、页面确认、导航结果与复制队列；`npm --prefix prototype test` 包含全部九个测试文件。`tests/enhancements.cjs` 和 `tests/experience.cjs` 检查真实 VS Code 窗口的交互；其他窗口脚本分别覆盖启动、大文件、中文、便携目录和升级。可用 `VSCMDR_TEST_EVIDENCE` 为窗口脚本指定独立的记录目录。首次读取 `node:sqlite` 可能打印实验性 API 提示，它仅用于开发测试中核对状态落盘，不进入发行包。

## 源码入口

- [bootstrap.ts](src/bootstrap.ts)：只读 Provider、命令、专用环境识别。
- [reader-provider.ts](src/reader-provider.ts)：同窗文件路由、页面、刷新、资源与历史。
- [worker-client.ts](src/worker-client.ts)：窗口内单 Worker、任务优先级、取消、超时和闲置回收。
- [resource-queue.ts](src/resource-queue.ts)：活动文档优先的有界图片读取队列。
- [reading-state.ts](src/reading-state.ts)：VS Code globalState 中的有界阅读状态。
- [files.ts](src/files.ts)：本地路径、编码、有界读取和图片检查。
- [rendering/pipeline.ts](src/rendering/pipeline.ts)：Markdown、清洗、标题和稳定块映射。
- [ui](src/ui/)：页面、大纲、查找、设置和位置恢复。
- [profile-defaults.json](profile-defaults.json)：专用工作台默认值。

旧原型文档的源码附录作为历史快照保留，停止全量同步。当前版本和主要改动见项目根目录 [CHANGELOG.md](../CHANGELOG.md)。
