# VscMdr 0.4.0 阅读完善实现与关键验证

日期：2026年11月28日。

0.4.0 已实现文件图标、大文档自动模式、专用环境提示处理、可收起的左侧大纲，以及查找和最近阅读等交互完善。按本次要求，只验证重要、关键项，未执行全面测试。

## 使用方式

关闭旧阅读窗口，完整解压 `dist/VscMdr-0.4.0-win-x64.zip`，在项目根目录执行：

```powershell
& './dist/VscMdr-0.4.0-win-x64/VscMdr.exe' --data-dir './data' --open './README.md'
```

沿用相同数据目录可保留阅读偏好和记录。首次需要选择有效的本机 VS Code；也可使用已有 `--code` 参数指定。文件关联和快捷方式仍指向旧发行目录时，从新版齿轮菜单重新登记。

完整操作见 [使用说明](../USAGE.md)。

GitHub 仓库提供同一份 [0.4.0 Windows x64 ZIP](../dist/VscMdr-0.4.0-win-x64.zip)，下载后完整解压。对应大小和 SHA-256 记录在本报告的发行核验附件中。

## 已实现功能

| 功能 | 实际行为 |
| --- | --- |
| 应用与文档图标 | EXE 内嵌两组图标，每组包含 16、24、32、48、64、128、256 像素。应用能力和快捷方式引用应用图标，`VscMdr.Markdown` 引用独立文档图标。 |
| 文件标签图标 | 专用扩展提供 Markdown 图标主题；三种后缀和最近阅读列表使用文档图标。 |
| 大文档模式 | 超过 20 MiB 或单行超过 256 KiB 自动进入，显示加载阶段，支持取消；大文档关闭代码高亮，保留原文和复制。 |
| 受限模式提示 | 专用配置设置启动提示和横幅为 `never`，松散文件策略为 `open`；旧专用配置通过独立标记迁移。 |
| 大纲整栏收展 | 标题栏“切换大纲”、栏头收起按钮及左侧窄条展开按钮；保留展开宽度。窄窗口以覆盖面板打开。 |
| 大纲状态 | 章节树折叠、过滤及滚动位置保存在本标签的 Webview 状态中，与阅读位置合并保存。支持方向键、Home/End 和单个 Tab 入口。 |
| 中文查找 | 输入法提交后计算；F3 和 Shift+F3 由原生命令处理，Enter 和 Shift+Enter 用于查找条；宽表格和代码块支持横向命中定位。 |
| 最近阅读 | 按文件名或路径过滤、单条移除、起始页查看全部。列表操作保留阅读位置和编码。 |
| 编码与路径 | 正常页可点击编码重新读取；编码在对应正文提交后保存。底部路径支持复制与资源管理器定位。 |
| 资源与位置 | 图片独立排队，活动文档优先；隐藏大文档释放完整快照。章节跳转使用有界布局校准，用户操作结束旧定位任务。 |

资源管理器的文件图标需要在 Windows 中确认 VscMdr 为对应后缀的默认应用。本次注册表检查使用独立临时子键，没有替用户改变系统的最终默认选择。

## 大文档实现与范围

文件读取将原始字节、解码后的字符预算和 Worker 文本区分处理，GBK 转换后的 UTF-8 长度不再误用原始文件大小上限。大输出仅返回片段，减少完整 HTML 的重复保留；页面按帧组装正文。

大文档使用浏览器原生 `content-visibility` 跳过离屏块的布局。完整 DOM 提交后，页面释放收到的 HTML 片段引用。底部按正文块位置显示近似进度，标记为“约”。

| 项目 | 当前配置 |
| --- | --- |
| 原始 Markdown 文件 | 最大 64 MiB。 |
| 解码后文本 | 最大 64 Mi 个 UTF-16 单元。 |
| 单行 | 256 KiB 触发大文档模式；1 MiB 硬上限。 |
| 单个顶层正文块 | 渲染后最多 2 MiB；例如一个连续段落或完整代码块。 |
| HTML 输出 | 普通模式最多 64 MiB，大文档最多 192 MiB。 |
| 文档结构 | 标题 10000 个、渲染 token 200000 个、页面元素 200000 个。 |
| Worker 解析超时 | 普通 3 秒，大文档 30 秒；取消与超时终止 Worker。 |
| 图片 | 沿用既有格式、字节、像素、尺寸和帧数预算。 |

64 MiB 验收样本采用约 4 KiB 的普通段落，共提交 16385 个正文块，检查到结尾标记。复杂表格、大量小节点或极大的单个代码块仍受对应预算限制，不能据此宣称任意 64 MiB 文档均可渲染。

## 主要代码

- [launcher/main.cpp](../launcher/main.cpp)、[version.rc](../launcher/version.rc)、[图标生成脚本](../scripts/generate-icons.ps1)：图标引用、原生资源和多尺寸资产。
- [profile-defaults.json](../prototype/profile-defaults.json)、[bootstrap.ts](../prototype/src/bootstrap.ts)：专用图标和提示配置迁移、阅读命令。
- [files.ts](../prototype/src/files.ts)、[worker-client.ts](../prototype/src/worker-client.ts)、[pipeline.ts](../prototype/src/rendering/pipeline.ts)：自动模式、有界读取与渲染输出。
- [reader-provider.ts](../prototype/src/reader-provider.ts)、[resource-queue.ts](../prototype/src/resource-queue.ts)：资源队列、隐藏快照和提交后的编码保存。
- [ui/main.ts](../prototype/src/ui/main.ts)、[outline.ts](../prototype/src/ui/outline.ts)、[find.ts](../prototype/src/ui/find.ts)、[layout.ts](../prototype/src/ui/layout.ts)：侧栏、会话状态、查找、焦点和定位。
- [发行检查](../scripts/check-package.mjs)：文件白名单、哈希、系统依赖和两组原生图标尺寸。

专用界面配置仅迁移新增的提示和图标项，保留已有阅读设置。运行结构继续使用原生启动器及 VS Code 阅读扩展。

## 关键检查结果

验证环境：Windows 10 x64 `10.0.19045`、VS Code `1.148.0`、开发 Node.js `24.19.0`。

| 检查 | 结果 | 覆盖 |
| --- | --- | --- |
| TypeScript 检查及原生构建 | 通过 | 页面、Provider、协议与原生图标资源编译。 |
| 新增核心关键回归 | 7 项通过 | 20/32/64 MiB 读取、64 MiB Worker 渲染与取消、硬上限、编码提交、记录移除、资源优先级、隐藏大文档释放。 |
| 页面关键回归 | 3 项通过 | 大纲栏宽及窄窗口状态、折叠集合与位置合并保存、中文输入与单次结果切换。 |
| 既有关键回归定向复测 | 3 项通过 | 普通 VS Code 配置隔离、旧页面消息拒绝、连续刷新只提交最新结果。 |
| 原生关联检查 | 8 项通过 | 当前用户临时注册表子键、独立文档图标资源引用、路径引号、数据目录、重复登记及旧版本移除保护。 |
| 真实窗口关键流程 | 8 项通过 | 图标和提示、大纲整栏、隐藏重建、中文查找与原生 F3、窄窗口、最近记录、64 MiB 展示和刷新取消、原文件哈希。 |
| 发行文件检查 | 通过 | 120 个文件、两组七尺寸图标、逐文件哈希、原生 x64 系统依赖。 |

合计 29 项关键回归通过。本次没有执行完整历史测试套件、完整主题与缩放矩阵或 Windows 11 的默认应用人工确认。GUI 记录中的耗时包含页面发现、命令往返和检查步骤，不作为单次打开性能基准。

定向验证时修正了测试脚本的全局变量重复声明和取消触发时机；F3 统一使用原生命令，避免页面事件重复处理。最终实机检查包含等待后确认“只切换一次、关闭后不重新打开查找条”。

证据见 [关键检查汇总](verification/v0.4.0/critical/summary.json)、[实机结果](verification/v0.4.0/critical/gui-results.json)、[普通窗口截图](verification/v0.4.0/critical/reader.png)及[窄窗口截图](verification/v0.4.0/critical/narrow-outline.png)。发行清单与 ZIP 哈希分别见 [release.json](verification/v0.4.0/critical/release.json)和 [artifacts.json](verification/v0.4.0/critical/artifacts.json)。

## 关键检查复现

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1 -Zip
npm --prefix prototype run test:critical
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/build-launcher.ps1 -TestRegistration
$env:VSCMDR_TEST_CODE = 'C:/实际目录/Microsoft VS Code/Code.exe'
node tests/polish.cjs
```

完整历史测试命令保留供以后按需使用。本次按用户要求仅执行关键项。

## 临时文件清理记录

最终成功的实机检查已关闭自己创建的窗口并清理其临时环境。前两次失败检查留下的 `<TEMP>/vscmdr-polish-iFReEK` 和 `<TEMP>/vscmdr-polish-6Zc8yy` 清理操作被自动审批拒绝，工具仅返回 `blocked by policy`，因此这两份临时目录仍保留；它们不进入发行包。
