# VscMdr P0 原型

本原型验证“选择真实本地 Markdown 文件并显示只读正文”的完整链路。配套方案见 [原型开发编码方案](../VscMdr_原型开发编码方案_v0.1.md)，本轮问题及遗漏见 [编码核查报告](../VscMdr_原型编码核查报告_v0.1.md)。

已提供本地文件选择、UTF-8 和 BOM、基础 Markdown、表格、代码高亮和复制、基础标题大纲、文档及章节链接、单窗口内规范路径复用、手动刷新，以及受限的本地栅格图片读取。原文和资源均不写回。

## 构建与运行

在本目录执行：

~~~powershell
npm ci
npm run build
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ./scripts/start.ps1 -CodePath 'C:/实际安装目录/Microsoft VS Code/Code.exe'
~~~

也可在启动时直接指定一篇文档：

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ./scripts/start.ps1 -CodePath 'C:/实际安装目录/Microsoft VS Code/Code.exe' -FilePath './examples/docs/演示 文档.md'
~~~

路径示例需替换为本机实际安装位置。执行策略参数只作用于本次 PowerShell 进程。脚本可探测标准 User 或 System 安装，未找到时必须指定；最低版本检查为 1.90.0，实测版本见下文。它为每次运行生成独立会话目录，清理从调用终端继承的 VSCODE_* 环境变量；开发扩展只从当前原型目录加载。

所选 Code.exe 旁存在便携版 data 目录时，脚本会拒绝启动，因为该目录会覆盖隔离参数。请使用不带 data 的独立 VS Code 程序副本或常规安装；不要移动或删除日常便携版的 data。当前 P0 不自动准备程序副本。

打开后点击“打开 Markdown”。也可以在该专用窗口中运行命令“VscMdr: 打开 Markdown 文件”。不要求先打开文件夹或项目。Node.js 和 npm 仅用于开发构建，正式 Host 与安装方案见主开发大纲。

## 验证

~~~powershell
npm test
~~~

当前 53 项通过：核心 26 项、模拟扩展宿主 14 项、DOM 交互 8 项、Windows 启动脚本 5 项。测试覆盖真实文件、旧快照、并发打开、版本淘汰、资源预算、线程终止、启动参数和只读哈希。

另在 Windows 的真实 VS Code 1.148.0、宿主 Node 24.22.1 中通过 6 项集成检查，记录见 [集成结果](verification/vscode-integration.json)。实际页面回传了 DOM 渲染完成，示例包含 6 个标题、1 个代码块、1 个已读取本地图片资源。图片视觉效果、鼠标交互和系统剪贴板仍需人工验收。

重跑真实宿主检查时，在上述启动命令末尾增加 `-IntegrationTest`。该开关要求演示文档参数，使用独立测试会话，打印 integration-result.json 路径，并在测试结束后退出测试窗口。该检查不会由 npm test 自动启动。诊断导出仅在扩展开发或测试模式下启用。

方案源码附录可通过 `npm run docs:sync` 更新，再运行 `npm run docs:check` 检查。

## 原型范围

- 文档上限 2 MiB，单行上限 65,536 个 JavaScript 字符长度单位。
- 单图上限 2 MiB，图片总量上限 8 MiB；只加载本地 PNG、JPEG、GIF、WebP、BMP。
- 单图任一边不超过 8,192 像素，画布不超过 1,600 万像素；每次渲染的引用画布合计不超过 3,200 万像素。该限额不统计动画的所有帧。
- 解析 token 上限 50,000，标题上限 2,000，工作线程 3 秒超时并设置独立 JS 堆限额。
- 本地文档不自动读取 UNC 图片；位于 UNC 的文档只自动读取同一服务器与共享中的图片。未实际挂载 UNC 验证。
- 原始 HTML 以文字显示；远程图片和 SVG 暂不加载。
- 当前仅复用单窗口内规范路径；没有跨窗口全局去重或 C# Host。
- 未实现数学公式、Mermaid 图形、完整任务列表、专用查找、阅读状态持久化、拖放文件打开、文件关联及外部自动刷新。完整首版仍须实现这些必需能力。
- 当前大纲支持层级缩进、点击和滚动高亮，折叠、过滤和宽度设置留在后续编码阶段。
- 专用会话目录位于本地应用数据目录的 VscMdr/prototype 中，P0 不自动回收旧会话。正式版应采用有界状态和缓存管理。

P0 的构建与核心测试结果不能替代完整首版验收，也不代表已验证所有 VS Code 版本。
