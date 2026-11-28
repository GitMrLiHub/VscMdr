# VscMdr 原型编码核查报告

> 当前实现以 [VscMdr 0.3.0 编码与验证报告](VscMdr_轻量封装编码与验证报告_v0.3.md) 为准。本文保留历史需求或实现记录；已退出工程的源码链接转向 0.2.0 归档，旧源码附录停止同步。


核查日期：2026年11月28日  
核查对象：[prototype](../prototype/README.md) 全部运行源码、清单、构建与启动脚本、锁文件、样例、测试及[编码方案](VscMdr_原型开发编码方案_v0.1.md)。  
依据：[开发需求总纲](VscMdr_开发需求总纲_v1.0.md)、[分步骤开发大纲](VscMdr_分步骤开发大纲_v1.0.md)现行修订，以及[产品构想](VscMdr%20产品构想与总体设计思路文档.md)。

## 1 核查结论

原来的 18 项核心测试通过，但不足以证明启动、会话并发和页面状态正确。本轮发现并修正了下列 18 组问题，补充到 53 项自动检查；另外在真实 VS Code 1.148.0 / Node 24.22.1 中通过 6 项集成检查。实际页面已执行受限脚本、写入 Markdown DOM 并向扩展回传渲染完成。

现在可以确认 P0 的“真实文件打开、只读正文渲染、标题和代码数据生成、合法本地资源读取、当前窗口内复用及异常处理”链路通过所列检查。当前仍是 P0，未达到完整首版验收；第 4 节逐项保留必需功能缺口。

## 2 本轮发现和修正的问题

“高”表示可能破坏隔离、稳定性或核心打开链路；“中”表示常规或异常阅读行为错误；“低”表示反馈或显示不完整。分组按用户可观察行为划分，部分分组包含多个相关修正。

| 编号 | 级别 | 原问题及触发条件 | 已采取的修正 | 主要位置 |
| --- | --- | --- | --- | --- |
| F01 | 高 | markdown-it 锁定 14.2.0，依赖审计命中耗时漏洞，包含启用的 linkify 和默认链接引用解析路径。 | 升级并精确锁定 14.3.3，更新 lock，重新构建与渲染检查。 | [package.json](../prototype/package.json)、[锁文件](../prototype/package-lock.json) |
| F02 | 高 | Code.exe 相邻 data 目录进入便携模式，覆盖 user-data-dir 与 extensions-dir，原脚本仍宣称已隔离。 | 启动前拒绝该形态，保留明确原因；检查最低版本和产品元数据。 | [start.ps1](../prototype/scripts/start.ps1) |
| F03 | 高 | 从普通 VS Code 终端启动时继承 VSCODE_PORTABLE、缓存、语言配置和 IPC 等环境变量，可能引用日常环境。 | 保存并清理所有继承的 VSCODE_* 及 ELECTRON_RUN_AS_NODE，启动后 finally 恢复；参数测试检查清理结果。 | [start.ps1](../prototype/scripts/start.ps1)、[启动测试](../prototype/tests/startup.test.cjs) |
| F04 | 高 | 扩展仅凭环境标记调整全局设置，没有验证实际存储目录。 | 检查 globalStorageUri 确实位于本次专用用户数据中，才启用专用启动和配置修改。 | [extension.ts](../prototype/src/extension.ts) |
| F05 | 高 | autoUpdate 配置修改发生在 Provider 注册前；策略拒绝修改会导致扩展整体无法启动。 | 先注册 Provider 和命令，再按实际 schema 调整；失败显示告警，阅读器继续可用。 | [extension.ts](../prototype/src/extension.ts) |
| F06 | 中 | 同一文件同时打开时没有正在打开的占用；章节请求也可能互相覆盖。 | 合并同真实路径的 Promise，失败释放；章节使用递增请求号，旧请求不覆盖新目标。 | [extension.ts](../prototype/src/extension.ts)、[宿主测试](../prototype/tests/extension.test.cjs) |
| F07 | 中 | 源文件删除后，旧快照中的文内章节链接还会 realpath，导致可见正文不能跳转。 | 当前文档锚点直接在会话中导航；已知会话直接复用，保留快照和代码复制。 | [extension.ts](../prototype/src/extension.ts) |
| F08 | 中 | 页面不校验过期 render/error；排入动画帧的旧跳转也可能操作新正文。 | loading/error 携带版本，前端淘汰旧版本；动画帧执行时再次核对内容版本。 | [webview.ts](../prototype/src/webview.ts) |
| F09 | 中 | 复制代码后把顶部状态改成“已复制”，掩盖“旧快照”；旧复制回执也无版本。 | 回执绑定内容版本；新增独立复制状态，保留只读状态及原告警。 | [webview.ts](../prototype/src/webview.ts)、[shell.ts](../prototype/src/shell.ts) |
| F10 | 中 | 只有围栏代码有复制按钮，CommonMark 缩进代码块缺失；高亮异常可使整篇渲染失败。 | 两种代码块共用渲染及权威复制数组；高亮异常退回转义内容。 | [render-worker.ts](../prototype/src/render-worker.ts) |
| F11 | 中 | 图片仅限制文件字节；小文件也可能声明巨大尺寸。 | 固定 image-size 2.1.0，检查尺寸头、单边、单图及总画布像素预算。 | [files.ts](../prototype/src/files.ts)、[limits.ts](../prototype/src/limits.ts) |
| F12 | 高 | file://server/share 图片可触发自动访问其他 UNC 共享；“只读本地图片”未区分这种网络文件访问。 | 本地文档不自动加载 UNC 图；UNC 文档自动资源只允许同服务器及同共享；实际读取前再次检查规范路径。 | [files.ts](../prototype/src/files.ts) |
| F13 | 低 | 有合法文件头但图像损坏时，浏览器解码失败仅显示破图，没有合理提示。 | 为图片注册 error，将其替换为包含 alt 的文字占位并重算进度。 | [webview.ts](../prototype/src/webview.ts) |
| F14 | 中 | 取消只作用于渲染线程，文件读取循环继续；CR 单独换行的有效文件可能被误判为超长单行。 | 文件 I/O 前后检查 AbortSignal；支持 LF、CRLF、CR 换行检查。 | [files.ts](../prototype/src/files.ts) |
| F15 | 中 | 仅限制 HTML 字符量，仍可能创建大量小 DOM 节点。 | 增加 50,000 个解析 token 的预算，含 inline 子节点；标题超限尽早停止，并对工作线程设置 JS 堆预算。 | [limits.ts](../prototype/src/limits.ts)、[渲染线程](../prototype/src/render-worker.ts) |
| F16 | 中 | 工作线程若返回 null 等异常形态，消息回调可能抛出未处理异常；入口参数也缺少防御。 | 校验返回结构、输入字节和超时参数；覆盖提前退出、异常回复、超时和实际线程终止。 | [worker-client.ts](../prototype/src/worker-client.ts) |
| F17 | 中 | 读取函数支持大写后缀，但清单、默认关联和只读规则只显式列出小写。 | 三处统一使用大小写字符组 glob；实际自定义编辑器选择仍需在更多目标版本验证。 | [清单](../prototype/package.json)、[start.ps1](../prototype/scripts/start.ps1) |
| F18 | 低 | 首次读取失败后正文仍是起始提示，底部显示“尚未打开”，无法明确知道失败目标。 | loading 携带尝试路径；初次失败显示重试与选择其他文件提示，已有快照继续保留。 | [extension.ts](../prototype/src/extension.ts)、[webview.ts](../prototype/src/webview.ts) |

markdown-it 受影响条件和修复版本依据维护方的[安全公告](https://github.com/markdown-it/markdown-it/security/advisories/GHSA-gfr2-rv44-r23c)及[14.3.3 发布记录](https://github.com/markdown-it/markdown-it/releases/tag/14.3.3)。便携目录覆盖命令行参数的行为依据 [VS Code 官方说明](https://code.visualstudio.com/docs/setup/portable)。

本轮还补充了页面 rendered 版本回执，用于判断 DOM 是否已写入；开发或测试模式可导出只读诊断计数供真实宿主检查。正常生产模式不导出该测试接口，没有添加页面可执行任意命令或读写路径的通道。专用配置按目标版本关闭内置 AI 界面，依据 [VS Code 1.104 说明](https://code.visualstudio.com/updates/v1_104)；该设置不等于证明整台电脑无网络活动。

## 3 已执行检查与证据

| 检查层次 | 结果 | 证明范围 |
| --- | --- | --- |
| TypeScript 严格检查 | 通过 | 编译类型及 API 形态与 @types/vscode 1.90.0 基线一致。 |
| esbuild | 通过 | 扩展、工作线程、核心及前端分别生成，离线 CSS 资产齐全。 |
| 核心测试 | 26 项通过 | 实际文件、编码、规模、引用、图片、Markdown、消息与线程。 |
| 扩展宿主替身 | 14 项通过 | 会话、并发、失败释放、跨文档导航、配置隔离和关闭处理。 |
| 页面 DOM | 8 项通过 | 执行实际打包脚本，检查交互与版本；布局和主题观察器有替身。 |
| Windows PowerShell | 5 项通过 | 真正的脚本解析、拒绝场景和启动参数；正向启动使用可记录参数的控制台替身。 |
| 真实 VS Code | 6 项通过 | 独立测试窗口、真实 Webview 回执、只读标签、同文件复用、同名文档、原文哈希及关闭释放。 |
| npm audit | 0 项已知漏洞 | 本次执行时的完整依赖树，包含开发依赖；不是未来无漏洞保证。 |
| 源码附录 | 25 个文件一致 | 使用 docs:sync / docs:check 生成并核对。 |

### 3.1 重现自动检查

在 prototype 中执行：

~~~powershell
npm ci
npm test
npm audit
npm run docs:check
~~~

npm test 总数为 53。修改源文件或说明后，先运行 npm run docs:sync 更新方案附录，再用 docs:check 检查。PNG 与 lock 已提供，不展开在附录中。

### 3.2 真实宿主记录

本次主机为 Windows 10 专业工作站版 10.0.19045 x64，VS Code 1.148.0，宿主 Node 24.22.1。结果文件：[vscode-integration.json](../prototype/verification/vscode-integration.json)。正常 npm test 不启动 GUI；真实宿主检查另行执行。

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ./scripts/start.ps1 -CodePath 'C:/独立程序目录/Code.exe' -FilePath './examples/docs/演示 文档.md' -IntegrationTest
~~~

请替换 CodePath。脚本打印独立会话与 integration-result.json 的路径，测试结束关闭测试窗口。所用测试入口是 [VS Code 官方扩展测试接口](https://code.visualstudio.com/api/working-with-extensions/testing-extension)。

当前机器现有 VS Code 是带 data 的便携版。为避免它覆盖隔离参数，本轮只将 Code.exe 与其版本对应的程序资源复制到单独临时测试目录，未复制 data；测试使用独立用户数据和扩展目录。原日常实例未被关闭。P0 尚不自动准备这种程序副本，日常便携版需要单独选择无 data 的程序位置。

示例真实渲染回执对应 6 个标题、1 个代码块、1 个已读取本地图片资源。这里“已读取资源”不等于已检查图片视觉解码；DOM 回执也不等于字号、布局、焦点和颜色已经人工验收。

### 3.3 只读检查

核心测试读取并渲染根目录实际 Markdown，检查前后哈希及目录清单；集成检查也对真正的演示文件比较源字节。文件、图片读取使用只读句柄；阅读状态写入专用目录。外部改写测试仅操作测试临时文件。

## 4 对照完整首版仍存在的遗漏

下列功能是需求缺口，不能用上述测试通过代替。它们此前按 P1 至 P3 规划，本轮保持原需求和完成标准。

| 必需能力 | 当前实现及缺口 | 后续编码位置及验收重点 |
| --- | --- | --- |
| 数学公式 | 未加载 KaTeX，公式仍是普通 Markdown 内容。 | P1 MathRenderer：内嵌固定库、字体、错误隔离和正常公式样本。 |
| Mermaid | 未生成图形，围栏仍显示代码。 | P1 DiagramRenderer：离线库、安全 SVG、异步布局完成。 |
| 完整常用语法 | 任务列表插件与允许的安全 HTML 未实现。 | P1 MarkdownPlugins：固定语法样本与净化，不执行文档脚本。 |
| 大纲完整交互 | 只有缩进、点击及滚动高亮。 | P1：折叠、过滤、显示隐藏、展开层级、长标题模式、可调宽度与跟随。 |
| 文档内查找 | 没有自有查找条及匹配状态。 | P1 FindController：查找可见正文、前后匹配、切标签清空、刷新重算。 |
| 阅读设置 | 只随工作台主题，没有偏好界面或持久化。 | P1/P2 Preferences：字体、字号、行距、正文和大纲宽度、跨窗口同步。 |
| GBK/GB18030 | 仅 UTF-8/BOM，解码失败明确报错。 | P1 DecodeService：只读选择与每文档偏好，不转码回写。 |
| 返回与前进 | 直接跳转，来源标签保留，没有位置导航栈。 | P2：文内与跨文档有界历史，跨窗口返回上下文。 |
| 阅读位置、最近阅读、最近关闭 | 仅保留同一会话隐藏 DOM；关闭重开和重启不恢复位置。 | P2：独立持久状态、格式版本、显式重开和历史恢复优先级。 |
| 全部窗口去重 | 只有当前扩展宿主 Map；不存在跨进程锁或协调服务。 | P2 Host：单 exe 双模式、预留确认、窗口选择、重试及服务退出竞态。 |
| 新建阅读窗口及外部路由 | 没有正式独立 Host，也没有最近活动窗口选择。 | P2：双击、新窗口、外部批次路由及前台激活。 |
| 拖放真实文件 | 页面拒绝拖放，未接收真实 URI；原生窗口外框行为不可全局取消。 | P2：限定支持区域、拒绝目录/混合输入；误开工作区后的恢复流程。 |
| 文件关联与 Shell 批量 | 只有选择器多选；启动参数只接收单篇 FilePath。 | P2/P3：当前用户关联、Shell 多进程批次去重与逐项错误。 |
| 外部自动刷新 | 只有手动刷新。 | P3：文档及资源监听、原子替换、合并事件、大纲与查找同版本更新。 |
| 精确布局和位置恢复 | 手动刷新按比例恢复；图片延迟加载仍可能漂移。 | P1/P3 LayoutController：锚点及上下文、有界布局等待、用户滚动后停止校准。 |
| 资源与内存管理 | 有字节、画布像素及 token 上限，没有完整 DOM/解码内存和动画帧预算。 | P1：多帧图像、资源缓存、引用额度、总内存与常用同时打开规模。 |
| 大量标签与长期运行 | retainContextWhenHidden 保留每页 DOM，没有回收策略。 | P2/P3：隐藏页状态重建、预算、重复开关和长时间测试。 |
| 长路径及网络文件 | 部分路径纯函数通过；没有真实长路径或挂载 UNC 验证。 | P2/P3：>260 字符、共享、大小写敏感目录、硬链接、映射盘与系统 I/O 超时。 |
| 默认配置升级与缓存清理 | 每次新建用户数据；不迁移偏好，不自动回收旧会话。 | P3：管理键白名单、用户值保留、版本迁移、回退和有界清理。 |
| 正式安装与运维 | 没有 C# Host、安装包、更新排空与回滚。 | P3：自包含 Host、离线扩展及资产、版本清单、失败恢复与卸载。 |
| 起始页与底部信息 | 已有打开和基础只读/路径/进度；最近阅读与设置入口缺失。 | P1/P2：补齐入口和编码状态，告警保持显著。 |

产品构想仍含早期的文档库全文搜索和自动恢复设想；本轮按现行总纲及开发大纲执行。文档库全文搜索已排除，重启不自动恢复旧标签集合；这些不列为需要补做的功能。

## 5 尚需人工和目标环境验证的内容

需要继续验证真实鼠标与键盘导航、复制到外部程序的缩进与换行、图片实际解码、深色/浅色及高对比度可读性、窗口焦点、无障碍、断网观察和常用文档规模。当前没有覆盖 Windows 11、其他 Windows/VS Code 版本、其他架构及所有安装形态，engines 的版本区间只是编译兼容声明。

文件读取虽然在异步调用前后检查取消，但不能强制打断尚未返回的系统文件调用。UNC 同共享策略、静态画布像素预算和 token 上限均不是操作系统沙箱或完整的内存上限。若这些边界导致正常验收样本失败，应继续修复并校准，不能以保护提示替代功能验收。

P0 修正后的核心链路已有自动与真实宿主证据，完整首版仍应按第 4 节逐项编码，并完成总纲 14 项及大纲补充场景验收。

## 6 本轮测试缓存保留情况

真实宿主测试已退出，成功报告已复制到工程 verification 目录。递归清理测试程序副本被自动审批拒绝，返回原因仅为 `blocked by policy`，因此本轮临时目录保留：

- 程序副本：`prototype/.audit/runtime-e7f9749b38344abd9bb0121120bd81cf`，位于当前工作区内，不含便携版 data。
- 测试辅助文件：`prototype/.audit/runtime-path.txt`、`prototype/.audit/check-artifacts.cjs`。
- LocalApplicationData/VscMdr/prototype 下本轮的三个测试会话：`session-4baa4e5de49c414399f37ea249ce683c`、`session-362ff55d48ef46d6a3836db9a06fb8b8`、`session-4d595dad196648edac615413e265ee30`。

这些目录属于测试缓存，不纳入源码附录或正式交付包；`.audit` 已加入忽略规则。上述清理限制不影响源码检查、53 项自动检查和已留存的 6 项真实宿主结果。
