# VscMdr 独立打开与阅读交互编码实现方案

> 当前实现以 [VscMdr 0.3.0 编码与验证报告](VscMdr_轻量封装编码与验证报告_v0.3.md) 为准。本文保留历史需求或实现记录；已退出工程的源码链接转向 0.2.0 归档，旧源码附录停止同步。


版本：0.2  
制定日期：2026年11月28日  
适用阶段：由 P0 演进为可日常使用的独立阅读版本 R1  
文档性质：待实施的编码规格、接口约定、开发任务和验收依据

实施状态更新：本轮已交付 0.2.0 独立阅读原型。本文保留制定时的规划和验收定义，当前代码、实际偏差、产物和验证结果请以 [R1 编码实现与验证报告](VscMdr_R1_编码实现与验证报告.md) 及 [使用说明](../USAGE.md) 为准。

后续选型调整：下一阶段按用户确认的 [轻量封装瘦身方案 v0.3](VscMdr_轻量封装瘦身方案_v0.3.md) 实施。本文中的 C# Host、运行库发布、多窗口协调、SQLite 和专用拖放等设计作为 0.2.0 历史记录，不再作为轻量版新增或保留要求。

阅读导航：第 4 至 7 节定义独立打开和跨窗口；第 8 至 21 节定义阅读交互及状态；第 23 至 25 节可直接用于逐文件编码与构建；第 26 至 28 节用于验证和交付。

## 1. 本阶段目标与需求优先级

本阶段完成“从 Windows 独立打开真实 Markdown 文件，持续、方便地阅读”的完整流程。交付物包括 VscMdr.exe、阅读扩展、离线资产、桌面入口、文件打开方式和使用说明。最终用户从 EXE 或文件入口使用产品，不需要执行 npm、PowerShell 构建命令或进入扩展开发模式。

本阶段依托本机已安装的 Microsoft VS Code。独立指入口、阅读窗口、配置、状态和文件路由独立；发行包仍需要合适的 VS Code 运行环境。

按照本次用户指示，数学公式和 Mermaid 图表的图形渲染移出本阶段。公式保留其原始可读文字，Mermaid 围栏作为普通代码块展示和复制；不加载相关运行库、字体或执行脚本。这两项不再阻断 R1 验收，后续可通过渲染插件增加。其他阅读、只读、隐私和隔离要求继续生效。

### 1.1 依据与冲突处理

| 依据 | 本方案采用方式 |
| --- | --- |
| [开发需求总纲 1.0 修订1](VscMdr_开发需求总纲_v1.0.md) | 文件、窗口、导航、状态、只读和隔离行为基线。公式、图表按本次阶段调整处理。 |
| [分步骤开发大纲](VscMdr_分步骤开发大纲_v1.0.md) | 保留统一路由、单个 Host 产品、跨窗口去重和生命周期设计。 |
| [原型开发编码方案](VscMdr_原型开发编码方案_v0.1.md) | 复用 P0 文件读取、工作线程、Provider、消息及受限资源实现。P1 至 P3 的工作重新按 R1 排序。 |
| [原型编码核查报告](VscMdr_原型编码核查报告_v0.1.md) | 作为已知缺口和既往验证记录，不能代表 R1 已完成。 |
| [文档核查与修订说明](VscMdr_文档核查与修订说明.md) | 继续遵守公开 API、CSP、资源授权和工作台边界。 |
| [产品构想](VscMdr%20产品构想与总体设计思路文档.md) | 采用专注阅读、标题导航和多标签思路；早期文档库搜索和自动恢复文档集合不进入本阶段。 |

用户本次阶段指示优先于旧文档中“公式和图表为当前阶段必需”的描述。本文只调整阶段交付，不将尚未编码的行为写成已有能力。

### 1.2 R1 的用户完成场景

1. 双击 VscMdr.exe，出现有打开、最近阅读和设置入口的起始页。
2. 通过“打开文件”选择一篇或多篇 Markdown，直接进入只读正文。
3. 注册打开方式后，可从资源管理器打开 Markdown；已有阅读窗口接收文件。
4. 文档显示真实路径；不同目录的同名文件可以同时阅读。
5. 同一实际文件在全部阅读窗口中只保留一份有效阅读实例。
6. 左侧大纲支持折叠、过滤、点击、当前章节跟随和宽度调节。
7. 当前文档可以查找、高亮、逐项定位和清楚提示无结果。
8. 文内、跨文档跳转后可以后退、前进；普通再次打开已开文档保留当前位置。
9. 关闭后手动重开可恢复位置；最近阅读和最近关闭可用；重启显示起始页。
10. 其他程序修改文档后自动刷新，正文、大纲、查找和位置同步更新。
11. 设置即时生效，并在其他窗口和重新启动后保留。
12. 整个流程不改写源 Markdown、图片、源目录和日常 VS Code 配置。

### 1.3 阶段边界

| 项目 | R1 行为 |
| --- | --- |
| Markdown | 标题、段落、列表、引用、表格、删除线、任务列表、链接、图片、代码块。 |
| HTML | 仅支持第 12 节定义的安全标签；不执行文档脚本、表单或外部样式。 |
| 公式与图表 | 保留文字或代码，不执行公式、图表渲染。 |
| 文档查找 | 仅当前活动文档；不建立文档库或跨文件索引。 |
| 文件操作 | 读取和复制；文件改名、移动、删除和编辑由其他软件完成。 |
| 多窗口 | 多个独立阅读窗口；每窗多个标签；不增加同窗并排产品流程。 |
| 拖放 | 以 Host 原生专用拖放窗口作为确定的文件路径入口；正文接收真实 URI 是可选增强，详见第 10 节。 |
| 网络 | 本地阅读离线可用；网页链接交系统浏览器；默认不自动加载远程图片。 |
| 发布 | 当前用户安装或解压运行、手动升级与回退；不建设在线更新服务。 |

正文拖放的上述实施选择应写入 R1 使用说明：专用拖放窗口属于 VscMdr 的文件打开界面。它不等同于已经支持任意 VS Code 页面或外框拖入。

## 2. 当前工程事实与开始编码前的修复

### 2.1 可复用部分

| 文件 | 已有能力 | R1 处理 |
| --- | --- | --- |
| [extension.ts](../prototype/src/extension.ts) | 只读 Provider、选择文件、单窗会话、并发合并、手动刷新。 | 拆成生命周期、路由和刷新模块，接入 Host。 |
| [files.ts](../prototype/src/files.ts) | 真实路径、只读有界读取、UTF-8/BOM、链接及本地栅格图片。 | 分离身份、解码、资源和读取服务。 |
| [render-worker.ts](../prototype/src/render-worker.ts) | 同次解析产生正文、标题、引用和复制文本。 | 保留单一 token 来源，增加任务列表、安全 HTML 和正文块映射。 |
| [worker-client.ts](../prototype/src/worker-client.ts) | 超时、取消、实际线程终止和堆限额。 | 增加队列，避免多标签同时创建无界线程。 |
| [webview.ts](../prototype/src/webview.ts) | 正文、基础大纲、复制、链接、比例位置恢复。 | 拆分为大纲、查找、位置、布局、设置和页面控制器。 |
| [shell.ts](../prototype/src/shell.ts) | 自有页面和严格 CSP。 | 增加起始页入口、查找条、设置面板和底部状态。 |
| [start.ps1](../prototype/scripts/start.ps1) | 开发隔离会话。 | 保留为开发工具；最终用户入口由 Host 替代。 |

P0 的 53 项自动检查和 6 项真实宿主检查是既往记录。本次编写方案未重跑它们，不能据此写 R1 通过。

### 2.2 C00 必须先处理的基线问题

1. 文档已迁移至 docs。scripts/sync-doc.mjs 的 documentPath 应改为相对于 prototype 的 ../docs/VscMdr_原型开发编码方案_v0.1.md；附录链接改为 ../prototype/。
2. tests/core.test.cjs 仍扫描项目根目录并断言至少四篇 Markdown。将目标改为 docs，按明确文件集合或递归文档集合验证，不通过降低数量断言掩盖样本丢失。
3. 修复根 README、原型 README、旧方案和旧报告中的相对链接；代码围栏内的历史示例不按普通链接自动批量替换。
4. 为 P0 源码附录保留独立同步规则。新方案不复制未来全部源码，实际源码是实现依据；每个完成的模块在任务表中记录提交和结果。
5. 类型检查、构建、现有回归和文档检查恢复后，再开始结构调整。

### 2.3 环境准入

当前检查可用 Node 24.19.0、npm 11.17.0，未在 PATH 中发现 dotnet。Host 编码前需准备开发 SDK；这是开发前提，发行版不要求最终用户安装 SDK。

默认 Host 工程使用受支持的 .NET LTS、自包含发布，项目示例采用 net10.0-windows。SDK 的补丁版本和 NuGet 版本在首次建工程时固定到 global.json 和 packages.lock.json，不使用浮动版本。

应分别记录“实际可运行”和“厂商支持范围”。当前 [.NET Windows 支持表](https://learn.microsoft.com/en-us/dotnet/core/install/windows#supported-versions)对 Windows 10 的支持有版本、版本类型限制。既往记录中的 Windows 10 专业工作站版不能仅凭 P0 TS 测试推导出新 Host 受支持。C01 要先在本人机器运行自包含空 Host、命名管道、原生拖放和 VS Code 启动样例，结果写入环境记录。

若本人系统无法运行选定 Host，先完成兼容运行时适配并保持本文协议，再继续功能编码；不能以安装 SDK、换成扩展开发窗口或隐藏启动失败作为交付完成。Windows 11 和其他 Windows 安装分别记录结果。

## 3. 总体结构与工程布局

### 3.1 运行结构

~~~text
Windows 桌面入口 / 打开方式 / 命令行
                    |
          VscMdr.exe 客户端模式
                    |
        当前用户命名管道 + 请求编号
                    |
          VscMdr.exe 服务模式
          |         |          |
      窗口/占用表   SQLite状态   VS Code启动与激活
          |
      各专用 VS Code 窗口的 VscMdr 扩展
          |
      CustomReadonlyEditorProvider
          |
      自有 Webview：工具栏 / 大纲 / 正文 / 查找 / 状态
~~~

一个 Host 工程生成一个 VscMdr.exe，客户端、协调服务、专用拖放界面及必要的短时 I/O 辅助任务复用此程序。它们是运行模式，不新增独立 Launcher 产品或常驻托盘进程。

Host 服务负责文件路由、运行期占用、状态单点写入和窗口管理。文档正文及渲染 HTML 不经过协调协议。扩展负责只读读取、渲染、资源、面板和交互。

### 3.2 工程布局

保留 prototype 目录作为当前扩展工程，避免在同一批改动中迁移所有源码和测试。正式发布名和显示名称可以更新，内部 editor viewType 保持 vscmdr.reader。

~~~text
host/
  VscMdr.Host.csproj
  Program.cs
  Cli/Arguments.cs
  Bootstrap/CodeLocator.cs
  Bootstrap/SessionLauncher.cs
  Bootstrap/SettingsTemplate.cs
  Ipc/PipeServer.cs
  Ipc/PipeConnection.cs
  Ipc/FrameCodec.cs
  Coordination/ServiceLoop.cs
  Coordination/OpenRouter.cs
  Coordination/DocumentClaims.cs
  Coordination/WindowRegistry.cs
  Coordination/NavigationService.cs
  Identity/FileIdentityService.cs
  State/StateStore.cs
  State/Migrations.cs
  Shell/FileAssociation.cs
  Shell/DropWindow.cs
  Native/WindowActivation.cs
  Native/ReadWorker.cs

prototype/src/
  extension.ts
  protocol.ts
  readonly/reader-provider.ts
  readonly/reader-session.ts
  host/host-client.ts
  host/frame-codec.ts
  routing/open-router.ts
  files/readonly-file-service.ts
  files/decode-service.ts
  rendering/render-worker.ts
  rendering/worker-client.ts
  rendering/markdown-plugins.ts
  rendering/html-policy.ts
  resources/resource-service.ts
  refresh/refresh-controller.ts
  history/reading-state-client.ts
  ui/main.ts
  ui/outline-controller.ts
  ui/find-controller.ts
  ui/position-controller.ts
  ui/layout-controller.ts
  ui/preferences-controller.ts
  ui/home-controller.ts
  ui/shell.ts
  limits.ts

protocol/
  host-v1.md
  webview-v2.md
  schemas/
  fixtures/
scripts/
  build.ps1
  package.ps1
tests/
  host/
  integration/
docs/verification/
~~~

上表是拟新增结构。迁移每个现有文件时同步修改构建入口、核心导出和测试引用，不同时保留两套运行实现。

### 3.3 运行目录

~~~text
%LOCALAPPDATA%/VscMdr/
  bootstrap.json              已选 Code 路径、渠道、发布目录
  state/reader.db             位置、最近阅读、关闭记录、偏好、编码
  state/backups/              有界迁移备份
  releases/<version>/         Host、运行时 DLL、专用扩展及资产
  sessions/<sessionId>/
    launch.json               启动意图、会话和协议数据
    code-user-data/            本次窗口专用工作台数据
    diagnostics/              本次会话诊断
  cache/resources/            有界文档资源缓存
  logs/                       滚动日志
~~~

每个阅读窗口使用独立的工作台会话目录；长期阅读状态保存在 state，不能仅写在该窗口的 globalState 中。重启空窗口不依赖删除长期偏好或数据库。

## 4. 独立入口与最终用户流程

### 4.1 命令行契约

~~~text
VscMdr.exe
VscMdr.exe --open "D:\资料\说明.md"
VscMdr.exe --open "D:\资料\a.md" "D:\资料\b.markdown"
VscMdr.exe --open "D:\资料\a.md" --fragment "安装"
VscMdr.exe --new-window
VscMdr.exe --drop-window
VscMdr.exe --code "D:\Apps\VSCode\Code.exe"
VscMdr.exe --register-user
VscMdr.exe --unregister-user
VscMdr.exe --diagnostics
~~~

规则：

- 无参数：激活最近阅读窗口的起始页；无窗口则新建，不自动打开历史文档。
- --open 后接受多个原始路径；相对路径相对于调用者工作目录立即展开，传入服务时必须为绝对路径。
- --fragment 只可与一个文件搭配。文件路径中的井号属于文件名，不能按井号拆路径。
- --fragment 的空字符串表示明确回到文首；未提供该参数表示普通打开，两者分别保留。
- --new-window 总是创建空阅读窗口；随后打开文件仍服从全局去重。
- --code 校验并保存明确的 VS Code 路径，不关闭正在使用的窗口；失效路径给出选择界面。
- --register-user 只注册当前用户打开方式，不修改受保护的默认应用 UserChoice。
- --service、--io-worker 为内部参数，必须满足服务选主或父进程握手条件，不作为普通用户命令。
- 参数解析采用数组，不拼接 cmd、PowerShell 或可执行脚本字符串。

### 4.2 错误与退出

Host 采用 WinExe，正常打开无控制台。启动前失败以原生对话框给出原因、重试、选择 Code.exe 或查看诊断入口。已存在窗口时优先在发起窗口显示错误，避免每个文件弹一个对话框。

| 结果 | 内部退出码 |
| --- | --- |
| 打开或激活完成 | 0 |
| 输入参数不合法 | 2 |
| VS Code 缺失或不可用 | 3 |
| IPC、服务或协议失败 | 4 |
| 文件全部失败 | 5 |
| 批次部分失败 | 6 |
| 用户取消 | 7 |

消息已经送达管道不等于打开完成。客户端收到逐项最终结果后退出；等待时显示简短原生进度。启动超时可以继续等待或取消尚未执行项，不能偷偷重新投递成不同请求。

### 4.3 VS Code 探测与启动

CodeLocator 按以下顺序选择：

1. bootstrap.json 中用户明确保存且仍有效的路径。
2. 可确认的 User Stable。
3. 可确认的 System Stable。
4. 其他可确认的 Stable 安装。
5. 用户手动选择的 Insiders；不得因为版本号更高而自动选择。

校验产品元数据、架构、版本、必要程序文件和实际启动结果。Code.exe 相邻 data 目录可能覆盖隔离参数，继续采用 P0 的拒绝策略，并提示选择常规安装或不带 data 的独立程序位置。不修改或删除用户日常便携版的 data。

SessionLauncher 使用 ProcessStartInfo.ArgumentList，指定：

~~~text
--new-window
--user-data-dir <sessions/sessionId/code-user-data>
--extensions-dir <releases/version/extensions>
~~~

发行版不使用 --extensionDevelopmentPath，不向 VS Code 位置参数传入待打开 Markdown。文档由 launch.json 所指显式请求和服务派发给已握手的阅读扩展。

继承的 VSCODE_*、ELECTRON_RUN_AS_NODE 和开发调试环境只在新进程环境中移除，不改调用者全局环境。

扩展须在 20 秒启动预算内回报扩展版本、协议版本、会话编号、实际存储根和当前工作区。未握手不发送正文打开任务；失败显示诊断，不回退到普通源码窗口。

launch.json 使用仅当前用户可访问的目录和文件权限，包含随机会话 token。通过本产品环境变量传入清单路径，不把 token 放进命令行或日志。扩展先校验清单位于已登记 session 根，且实际 globalStorageUri 属于该会话用户数据，再启用专用行为。环境标记本身不构成隔离证明。

### 4.4 专用配置

保留 P0 的关闭自动保存、Hot Exit、恢复、临时预览标签、遥测、更新和推荐配置；增加阅读窗口标题及必要的只读关联。extensions.autoUpdate 按目标版本配置类型生成并在扩展就绪后核对。

用户阅读偏好写入状态服务。高级用户配置可保存在 VscMdr 自有 user-overrides.jsonc，生成会话配置时合并未知键，再应用管理键白名单；升级不重写该原文件或丢弃注释。

不在日常 VS Code 用户目录、工作区目录或源文档目录生成配置。误开文件夹时扩展不扫描、不授予信任，显示“返回阅读窗口”操作，转建专用空窗口并只恢复本次明确交接的阅读会话。

只读 Provider 使用公开的 [Custom Editor API](https://code.visualstudio.com/api/extension-guides/custom-editors)。共享 VS Code 安装本身仍可能被其他程序升级，兼容范围以实际检查记录为准。

## 5. Host 服务、命名管道和生命周期

### 5.1 选主与同步模型

- 当前用户互斥名称由产品名、协议大版本和 SID 哈希组成。
- 管道名称使用 VscMdr.<sidHash>.v1，不含文件名或文档内容。
- 本地管道限定当前用户。现代 .NET 使用 PipeOptions.CurrentUserOnly 与 Asynchronous；C# 侧和 Node 客户端仍校验会话握手。
- Windows 的 CurrentUserOnly 还检查提权级别。阅读器按普通用户运行；提权实例明确报错，不另开同用户第二套占用表。
- 所有占用、窗口、导航和数据库写入通过一个 ServiceLoop 串行提交。耗时路径探测、进程启动和磁盘操作在同步边界外执行，带结果编号回投。
- 任一 await 之前不得长期持有总锁；只在提交结果时原子复核版本和占用。

依据：[PipeOptions.CurrentUserOnly](https://learn.microsoft.com/en-us/dotnet/api/system.io.pipes.pipeoptions?view=net-10.0)。

### 5.2 帧格式

~~~text
4 字节无符号小端长度 + 对应长度的 UTF-8 JSON
~~~

最大帧长为 1 MiB。FrameCodec 必须处理半包、粘包、非法 UTF-8、零长度、超限和中途断开。每个连接有唯一写队列，不能由多个异步任务交叉写帧。心跳和大批次有独立频率限制。

批次同时受数量和编码后帧长限制，取较严格者。发送前检查实际 UTF-8 长度；超长路径组合无法放入一帧时明确要求拆批，不能截断路径。C# 管道名不带前缀，Node net.connect 使用对应的 Windows 管道完整路径。

协调消息不传 Markdown 原文、图片字节或渲染 HTML。必要的只读 I/O 辅助进程使用独立、有界的二进制标准流协议，不复用协调管道。

~~~typescript
interface HostEnvelope<T> {
  protocolVersion: 1;
  type: string;
  requestId: string;
  serviceEpoch?: string;
  sessionId?: string;
  sessionToken?: string;
  sequence?: number;
  payload: T;
}

interface OpenItem {
  path: string;
  fragment?: string;
}

type OpenOrigin =
  | 'shell' | 'picker' | 'drop'
  | 'link' | 'recent' | 'restore' | 'history';

interface OpenBatch {
  batchId: string;
  origin: OpenOrigin;
  sourceSessionId?: string;
  sourcePanelId?: string;
  preferredWindowId?: string;
  items: OpenItem[];
}
~~~

协议规范和 JSON Schema 放到 protocol。C# 与 TS 使用同一组固定 JSON fixtures 检查字段、空值和范围，不各自猜测枚举或大小写。

### 5.3 最小消息清单

| 消息 | 发起方 | 含义 |
| --- | --- | --- |
| Hello / Welcome | 客户端或扩展 / 服务 | 协商版本、服务 epoch、身份和连接能力。 |
| RegisterWindow | 扩展 | 登记真实会话、面板清单、启动意图和版本。 |
| Heartbeat / SyncReaders | 扩展 | 存活与所有者重登；不表示恢复历史集合。 |
| WindowFocus | 扩展 | 报告真实工作台焦点和活动面板，更新最近窗口。 |
| OpenBatch / BatchResult | 客户端或扩展 / 服务 | 固定目标、顺序处理、逐项结果。 |
| ClaimCandidate | 扩展 | 工作台直接创建候选面板时，取得显示授权。 |
| OpenGranted / ReuseOwner | 服务 | 新建授权或转交已有所有者。 |
| OpenConfirmed / OpenFailed | 扩展 | 确认 DOM 已可读，或明确打开失败。 |
| ActivateReader / Activated | 服务 / 扩展 | 激活窗口和对应面板，并回报实际状态。 |
| ReleaseReader | 扩展 | 仅释放相匹配的面板和 lease。 |
| PositionChanged / FlushPositions | 扩展 | 有序位置快照和关键操作前持久化。 |
| RequestRenderPermit / ReleaseRenderPermit | 扩展 | 仅传任务元数据，限制全局渲染并发；不传正文。 |
| GetState / StateSnapshot | 扩展 / 服务 | 读取最近阅读、关闭栈、偏好和文档状态。 |
| PatchPreferences / PreferencesChanged | 扩展 / 服务 | 校验、提交并广播偏好版本。 |
| Navigate / ReplayNavigation | 扩展或服务 | 新跳转和历史回放，避免回放再次入栈。 |
| UnregisterWindow / BeginDrain | 扩展或客户端 | 注销窗口或准备结束本产品服务。 |

### 5.4 窗口与服务退出状态

~~~text
Starting -> Reconciling -> Running -> IdleWaiting -> Draining -> Stopped
                                ^        |
                                +--------+ 新请求取消空闲退出
~~~

| 状态 | 规则 |
| --- | --- |
| Starting | 获取选主权并创建监听；未就绪客户端有界重试。 |
| Reconciling | 对仍存活的阅读进程请求重登；不能读取历史位置表来重开文档。 |
| Running | 接受请求；窗口启动预留、占用、数据库未完成写入均计在途任务。 |
| IdleWaiting | 无窗口、无客户端 UI、无启动预留、无在途任务时等待 2 秒。 |
| Draining | 关闭接受边界；新请求返回 RETRY_AFTER_DRAIN，不返回虚假受理成功。 |
| Stopped | 刷盘，关闭数据库、管道并释放互斥。 |

空闲检查、接受请求和进入 Draining 在同一 ServiceLoop 中决定。客户端保留原 requestId，有界重新连接和选主；不得在每次重试时生成新编号。

服务数据库保留短期请求结果和未完成启动意图。服务崩溃后先核对实际存活会话，已存在的面板直接接回占用。超过恢复期限且无法确认所有者已退出时保持“所有者待确认”，不同时授权第二个阅读实例。

心跳间隔初值 2 秒；连续缺失 3 次进入 Suspect。Suspect 不能立即释放占用；先检查原生进程身份和重登结果。确认进程退出后才释放。断连的旧窗口暂停新打开；失去有效 lease 的页面只能显示“连接中断”，不能继续声称拥有有效阅读实例。

## 6. 文件身份、批量路由与全局去重

### 6.1 文档身份

~~~typescript
interface DocumentIdentity {
  documentId: string;
  canonicalPath: string;
  canonicalUri: string;
  volumeIdentity?: string;
  fileIdentity?: string;
  identityMode: 'file-id' | 'canonical-path';
}

interface ReaderOwner {
  documentId: string;
  sessionId: string;
  windowId: string;
  panelId: string;
  leaseId: string;
  serviceEpoch: string;
}
~~~

documentId 是服务分配的稳定不透明标识。规范 URI 代表位置，文件标识辅助识别硬链接、重解析点等同一实际文件。不能把文件名、标签标题、全路径简单转小写或内容哈希当作唯一身份。

Windows 以只读属性句柄、共享读写及删除权限查询最终路径和 FileIdInfo。区分大小写目录时保留实际大小写语义。UNC 需要把服务器、共享及可用卷身份纳入判断；文件标识不可靠时明确退回规范路径，报告该路径模式的去重边界。

同路径原子替换视为当前文档的新内容：维持 documentId 和所有者，更新文件标识。不同路径的硬链接若被原子替换为独立文件，更新别名归属，不继续错误合并。

已经打开但磁盘暂时失效的文档，先查已知 URI/路径别名，可激活旧快照；首次打开的不存在文件不能创建替代文档。

### 6.2 打开优先级

1. 显式有效章节。
2. 后退或前进中的明确历史位置。
3. 已打开文档的当前有效位置。
4. 手动重开的已保存位置。
5. 文首。

明确章节不存在时提示，继续显示目标文档，保留可用当前位置或保存位置。新的用户导航淘汰旧定位请求。

### 6.3 占用状态机

~~~text
Absent -> Reserved -> Opening -> Open -> Closing -> Absent
                     |          |
                     +-> Failed +-> Disconnected/Suspect
~~~

预留具有 reservationId、租约、所有者、等待请求和到期时间。实际窗口/面板与 documentId 一起校验。

OpenRouter 的执行顺序：

1. 对请求和路径做结构校验；查已知有效所有者。
2. 未找到时在后台探测文件身份，回到串行边界再次查所有者及待处理预留。
3. 已打开返回 ReuseOwner；正在打开加入同一等待集合；否则原子 Reserved。
4. 按本批固定目标建立窗口或指派面板，发送 OpenGranted。
5. Provider 取得授权后读取正文；DOM 可读回执到达才提交 OpenConfirmed。
6. 首次读取失败显示只读错误面板，但释放有效文档占用。再次打开应复用该错误面板重试或替换它，不能留下成堆错误标签。
7. 失败、超时、取消或窗口退出向所有等待者返回逐项结果；旧 lease 的迟到确认不生效。

工作台直接打开的候选 Provider 在 ClaimCandidate 成功前只显示“正在确认打开目标”，不得先展示正文副本。已有所有者时转交激活并关闭候选；不支持的原生绕过行为有边界提示。

### 6.4 批次与最终激活

| 来源 | 未开目标的默认窗口 |
| --- | --- |
| Shell 双击或外部命令 | 批次开始时最近使用的阅读窗口；没有则新建。 |
| 文件选择器、最近阅读、关闭恢复 | 发起窗口。 |
| 专用拖放窗口 | 打开拖放界面时绑定的窗口；无绑定则按最近窗口。 |
| 文档链接 | 来源窗口。 |
| 新建窗口后打开 | 新建窗口；已有文档仍激活原所有者。 |

每批最多 100 个文件，超出明确拒绝并要求分批；不得静默截断。按传入顺序逐项处理，一项失败不终止其他项，最后一个成功项成为最终活动目标。批内去重和跨窗口复用优先于默认窗口。

Shell 将多选拆成独立进程时，可以在 80 毫秒接收窗口内合并处理，按到达顺序执行，固定同一默认窗口，不承诺还原系统未传入的选择顺序。执行期间新焦点变化不改变该批默认目标。

批次错误使用一个汇总面板，显示文件、结果和重试入口。取消只影响未开始的项；已打开项保留。

## 7. VS Code 窗口和 Provider 生命周期

### 7.1 面板职责

ReaderProvider 保留 CustomReadonlyEditorProvider，不实现保存、撤销、编辑事务或工作区文件写入。每个面板由 ReaderSession 持有：

~~~typescript
interface ReaderSessionState {
  documentId: string;
  panelId: string;
  leaseId: string;
  disposed: boolean;
  active: boolean;
  ready: boolean;
  loadRequestVersion: number;
  displayedContentVersion: number;
  resourceRevision: number;
  layoutRevision: number;
  navigationRequestId: number;
  latestPositionSequence: number;
}
~~~

这里明确区分“最近一次读取尝试”和“当前成功显示内容”。读取第 8 版失败仍可显示第 7 版旧快照；旧快照的复制、文内章节和查找可以继续操作，状态必须保持醒目。

成功内容版本直接取成功请求的 loadRequestVersion，允许跳号；例如第 9 次尝试成功即显示内容版本 9。不能另用一个计数器递增成功版本而丢失与读取请求的对应关系。

### 7.2 必须注册的事件

| 事件 | 行为 |
| --- | --- |
| onDidReceiveMessage | 校验页面 token、panelId、documentId、动作、索引和相关版本。 |
| panel.onDidChangeViewState | 上报 active/visible；切换文档时清空查找，激活时重建必要状态。 |
| window.onDidChangeWindowState | 更新最近活动阅读窗口；失焦仅更新快照，不逐次写导航历史。 |
| panel.onDidDispose | 取消任务、释放监听/资源、提交已缓存位置、记录关闭并释放匹配 lease。 |
| 扩展停用或连接中断 | 立即发送缓存位置；短时重连和重新登记，处理旧服务 epoch。 |

关闭时使用此前持续上报的位置，不能在 onDidDispose 之后再询问页面最后读到哪里。

### 7.3 原生窗口激活

扩展宿主 PID 不等于承载窗口的 GUI PID。Host 在启动时记录进程树、启动时间和独立 user-data-dir，结合 EnumWindows、GetWindowThreadProcessId 和会话标题标识找到本产品窗口。不能仅用标题或“第一个 Code.exe”定位。

激活分两步：Host 恢复/前置原生窗口；扩展 reveal 对应面板并确认实际 active。外部客户端能获得前台权限时，向正确目标进程交接权限。

Windows 可能拒绝前置。此时闪烁本产品任务栏并给出“文件已在该阅读窗口，请单击任务栏”的明确结果；不能把命令调用成功写成前台激活成功。依据：[AllowSetForegroundWindow](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-allowsetforegroundwindow)、[SetForegroundWindow](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setforegroundwindow)。

正常外部打开样本必须实测前台激活。系统限制下的任务栏提示属于异常边界记录，不能用来替代正常样本的激活成功。

## 8. 页面布局、入口和键盘规则

### 8.1 阅读页结构

~~~text
VS Code 外层：VscMdr 窗口与文档标签
+----------------------------------------------------------------+
| 打开  新窗口  后退  前进  查找  最近阅读  拖放打开  设置          |
| 文档错误 / 旧快照 / 连接状态 / 保护提示                          |
+------------------+---------------------------------------------+
| 大纲过滤         | 查找条：关键词  大小写  上一处 下一处 1/12 × |
| 展开 / 折叠      +---------------------------------------------+
|                  |                                             |
| 章节树           |                   正文                      |
|                  |                                             |
+------------------+---------------------------------------------+
| 只读 | 文件路径 | UTF-8 | 当前章节 / 进度 | 刷新状态              |
+----------------------------------------------------------------+
~~~

自有界面内的工具栏不依赖原生 Editor Title Bar。无文档起始页也显示打开、多选、拖放打开、新窗口、最近阅读和设置；不伪造 Markdown 文件。

正文滚动容器与内容根分开：reader-scroll 承担滚动、焦点和几何定位，document 只包含当前文档内容。查找高亮层、工具栏、状态、查找条和大纲不进入正文文本索引。

打开失败的页面显示目标路径、原因、重试和选择其他文件。无标题与大纲过滤无结果是两种独立状态。空文件显示“文档为空”，并作为成功读取记录。

### 8.2 阅读命令

| 命令 | 默认快捷键 | 范围与行为 |
| --- | --- | --- |
| vscmdr.open | Ctrl+O | 当前专用窗口文件多选。 |
| vscmdr.newWindow | Ctrl+Shift+N | 创建专用空窗口。 |
| vscmdr.find | Ctrl+F | 当前活动阅读页自有查找。 |
| vscmdr.findNext / findPrevious | Enter / Shift+Enter | 查找输入框内逐项定位。 |
| vscmdr.closeFind | Esc | 关闭查找，清除高亮，焦点返回正文。 |
| vscmdr.back / forward | Alt+Left / Alt+Right | 活动阅读流程的导航历史。 |
| vscmdr.restoreClosed | Ctrl+Shift+T | 手动恢复最近关闭记录。 |
| vscmdr.refresh | Ctrl+R | 重新读取当前文件，不触发网页整体重载。 |
| vscmdr.focusOutline | 无默认绑定 | 大纲过滤输入框。 |
| vscmdr.showHome | 无默认绑定 | 起始页，不关闭当前文档。 |

扩展通过 setContext 维护 vscmdr.readerActive，仅在本产品活动页面设置上述命令绑定；弹出系统对话框或原生快捷输入时不抢占。页面输入框自己处理 Enter、Shift+Enter、Esc，并阻止重复转发；需实测工作台与页面键盘优先级。

正文中的 PageUp、PageDown、Home、End、Ctrl+Home/End、选择和 Ctrl+C 采用浏览器正常行为。不拦截全部键盘事件，不让 Ctrl+F 进入源码编辑器。

### 8.3 标签行为

外层继续复用 VS Code 标签的切换、关闭和固定。专用配置关闭临时预览标签；不同目录同名文件通过标签描述和页面完整路径区分。

“固定”仅服务当前会话，不能成为启动时自动打开的理由。窗口关闭不改变其他窗口。最近关闭使用单独状态记录，不调用可能恢复普通工作台编辑器的通用历史命令。

## 9. 文件关联、桌面入口与 Shell 多选

### 9.1 当前用户注册

在 HKCU/Software/Classes 下注册产品自己的 ProgID，示例为 VscMdr.Markdown：

~~~text
VscMdr.Markdown
  默认值：VscMdr Markdown 文档
  DefaultIcon："<绝对程序路径>",0
  shell/open
    MultiSelectModel：Document
    command："<绝对程序路径>" --open "%1"

.md/OpenWithProgids
  VscMdr.Markdown：空值
.markdown/OpenWithProgids
  VscMdr.Markdown：空值
.mkd/OpenWithProgids
  VscMdr.Markdown：空值
~~~

注册 Applications/VscMdr.exe 的 SupportedTypes 和打开命令，必要时提供 RegisteredApplications/Capabilities 信息，使系统设置能够选择该打开方式。注册完发送关联变更通知。

不写受保护的 UserChoice 哈希，不无条件接管后缀默认值。使用说明引导用户通过 Windows“打开方式”或默认应用设置完成选择。

卸载只移除指向本产品当前路径的 ProgID、OpenWithProgids 项和快捷方式，不删除其他应用的关联，也不伪造恢复旧默认。

### 9.2 多选的真实边界

Document 模型可由 Shell 分别启动客户端，服务合并到同一目标窗口；选择顺序以服务收到的顺序为准。该模型在 Shell 中存在选择数量限制，不能宣称任意数量资源管理器多选都进入程序。超过系统限制时，用户使用阅读器多选框或显式 --open 批次，产品侧上限为 100 项。

依据：[Windows 文件类型注册](https://learn.microsoft.com/en-us/windows/win32/shell/fa-file-types)、[Verb Selection Model](https://learn.microsoft.com/en-us/windows/win32/shell/how-to-employ-the-verb-selection-model)。

### 9.3 桌面快捷方式

桌面和开始菜单快捷方式直接指向发行目录中的 VscMdr.exe，工作目录不是文档资源定位依据。安装路径含空格、中文和井号时，关联、快捷方式和进程参数须覆盖测试。

## 10. 拖放的确定实现路径

### 10.1 R1 支持的专用区域

起始页和阅读页的“拖放打开”按钮通过受限消息让 Host 打开一个小型原生 DropWindow。此窗口绑定 sourceWindowId，显示“将 Markdown 文件拖到此处”和目标阅读窗口；无来源时按最近窗口规则。

DropWindow 使用 WinForms AllowDrop、DragEnter、DragDrop 和 DataFormats.FileDrop 获取 Windows 原始路径。主线程为 STA。只接收文件路径数组，不读取浏览器 File 的内容，不保存临时 Markdown。

原生拖放方法依据：[WinForms AllowDrop](https://learn.microsoft.com/en-us/dotnet/api/system.windows.forms.control.allowdrop?view=windowsdesktop-10.0)。

### 10.2 输入验证和交接

1. DragEnter 仅判断是否有 FileDrop，显示复制光标；不在 UI 线程访问 UNC、递归扫描或读取大文件。
2. DragDrop 复制路径数组后交后台预检；路径数超过 100 拒绝。
3. 包含目录、工作区文件、非普通文件或不支持后缀时拒绝整批，并逐项说明；不扫描目录子文件。
4. 合法整批使用普通 OpenBatch，origin 为 drop，带绑定目标窗口。
5. 运行结果显示在该窗口；最后成功项激活。关闭 DropWindow 不关闭已打开文件。
6. DropWindow 存活计入服务工作量；关闭最后一个阅读窗口时不能遗失正在拖放的打开请求。

### 10.3 正文和外框拖放

R1 基础实现继续在 Webview 捕获并取消默认拖放，提示使用“拖放打开”。若目标 VS Code 版本通过公开能力提供真实 URI，可加入页面拖放适配器，并复用同一校验和路由；这项增强须单独记录可用版本。

不能把 File.name、浏览器 File 内容或工作台私有 preload 接口当成可靠路径来源。不能把仅能接收 text/uri-list 的示例写成已支持所有 Windows Explorer 拖放。

VS Code 标签区和窗口外框属于工作台操作。误开工作区按第 4 节恢复流程处理；不声明可取消整个工作台的原生文件夹打开行为。

## 11. 读取、编码与文件错误

### 11.1 DecodeService 契约

~~~typescript
type TextEncoding = 'utf-8' | 'gbk' | 'gb18030';

interface DecodedDocument {
  text: string;
  encoding: TextEncoding;
  hadBom: boolean;
  byteLength: number;
  lineCount: number;
  fingerprint: string;
}
~~~

ReadonlyFileService 继续使用 r 句柄、有界分块读取和取消检查。打开时允许其他程序继续写入、替换或删除文件。fingerprint 表示本次字节内容，可使用有界文件实际字节的 SHA-256；它服务内容版本识别，不充当文件身份。

### 11.2 解码顺序

1. 有显式编码选择时，按该编码只读解码；UTF-8 BOM 默认优先识别，不能让 BOM 显示为正文。
2. 无覆盖时严格 UTF-8；失败显示 GBK、GB18030 选择以及取消。
3. 选择结果成功显示后才保存该文档编码偏好。对错误字节序列明确提示，不用替换字符悄悄通过。
4. GBK 和 GB18030 的 TextDecoder 支持在实际扩展宿主检测；固定样本包含 GB18030 四字节字符，不能只用几个常见汉字证明支持。
5. 若宿主解码支持不满足，接入经该样本验证的固定版本解码组件；保留源字节，不转码回写。
6. 手动切换编码生成新的读取请求。刷新延续已选编码；文件已改为 UTF-8 时可提示重新选择，但不自动改用户偏好。

包含 NUL 或明显二进制结构时拒绝作为 Markdown。换行兼容 LF、CRLF、CR，统计与源行映射使用同一规则。

### 11.3 错误模型

~~~typescript
type ReaderErrorCode =
  | 'FILE_NOT_FOUND' | 'ACCESS_DENIED' | 'NOT_A_FILE'
  | 'UNSUPPORTED_SUFFIX' | 'ENCODING_REQUIRED' | 'DECODE_FAILED'
  | 'INPUT_LIMIT' | 'RENDER_LIMIT' | 'RENDER_TIMEOUT'
  | 'RESOURCE_MISSING' | 'IO_TIMEOUT'
  | 'HOST_UNAVAILABLE' | 'PROTOCOL_MISMATCH'
  | 'OWNER_UNCONFIRMED' | 'CANCELLED'
  | 'REQUEST_ID_CONFLICT' | 'RETRY_AFTER_DRAIN'
  | 'STARTUP_TIMEOUT' | 'ACTIVATION_DENIED'
  | 'STATE_WRITE_FAILED' | 'STATE_SCHEMA_UNSUPPORTED';

interface ReaderError {
  code: ReaderErrorCode;
  message: string;
  attemptedPath?: string;
  retryable: boolean;
}
~~~

业务判断使用 code，不解析中文错误文本。UI 始终显示具体文件和可执行操作。错误不启动源码编辑器、不新建同名替代文档。

## 12. 基础渲染、安全 HTML、代码和本地资源

### 12.1 固定渲染管线

~~~text
真实路径和身份
  -> 有界读取及只读解码
  -> 可终止工作线程
  -> markdown-it token
  -> 标题 / 正文块 / 链接 / 图片 / 复制文本
  -> 安全 HTML 处理及可信组件输出
  -> 首批正文可读
  -> 受限本地图片完成或失败
  -> 有界布局校准
~~~

保留 markdown-it 14.3.3、highlight.js 11.12.0 和 image-size 2.1.0 的当前精确依赖，升级单独检查。任务列表选用 [@mdit/plugin-tasklist](https://mdit-plugins.github.io/tasklist.html)，显式 disabled: true、label: false。新增依赖先确认与宿主兼容，再用精确版本安装并提交 lock。

KaTeX、Mermaid 和自动数学扫描插件不加入 R1。名为 mermaid 的围栏走现有代码块路径，复制文本来自权威 codeBlocks 数组。

### 12.2 标题和正文块映射

同一次 token 流生成：

~~~typescript
interface Heading {
  id: string;
  text: string;
  level: number;
  line: number;
  ordinal: number;
}

interface ContentBlock {
  id: string;
  kind: 'heading' | 'paragraph' | 'list' | 'table' | 'code' | 'quote';
  startLine: number;
  endLine: number;
  headingId?: string;
  textFingerprint: string;
  ordinal: number;
}

interface RenderOutput {
  html: string;
  fragments: Array<{ blockId: string; html: string }>;
  headings: Heading[];
  blocks: ContentBlock[];
  links: string[];
  images: Array<{ id: number; href: string; alt: string }>;
  codeBlocks: string[];
}
~~~

正文块赋予 vscmdr-block- 命名空间标识；章节继续用 vscmdr-heading-。元数据记录实际源行，供刷新和位置回退。不要从屏幕展示字符串反向计算行号。

标题 ID 与链接使用统一算法；增加中文、重复、标点、行内代码、图片 alt、Setext 和跳级样本。若将来调整算法，要保留读取旧位置记录的迁移/匹配逻辑。

fragments 由完整 token 子树生成，每项必须是可独立挂载的平衡结构。生产页面只接收 fragments 及元数据；汇总 html 在迁移期仅兼容旧核心检查，不能把两套大字符串同时传给页面。

列表、表格等必须按合法结构边界分段。超大纯代码通过可信 pre/code 容器分批添加文本节点，复制仍取完整权威数组。正文全部片段挂载后才发送 domReady；首次可见绘制只记性能，不作为完整打开确认。首次挂载取消时清除未完成正文并显示取消状态；刷新挂载取消时保留上一成功快照。

### 12.3 安全 HTML 策略

采用 [sanitize-html](https://github.com/apostrophecms/sanitize-html) 在受限解析管线中处理原始 HTML，使用明确白名单。不得仅把 markdown-it 的 html 选项改为 true 后直接 innerHTML。

| 原始标签或属性 | R1 策略 |
| --- | --- |
| br、hr、kbd、sub、sup、mark、details、summary | 允许常用语义，约束嵌套及节点预算。 |
| p、span、div、strong、em、del、blockquote、ul、ol、li、pre、code、表格标签 | 允许基本结构，样式由产品 CSS 管理。 |
| a href、img src | 清洗后收集为权威引用，改写为索引；不得直接访问原始 URL。 |
| h1 至 h6 | 纳入统一标题/锚点后才放行；未实现这一适配时转义为文字，不能制造大纲与正文不同源。 |
| script、iframe、object、embed、form、可交互 input | 不放行；可信任务列表生成的 disabled checkbox 单独处理。 |
| style、外部 stylesheet、SVG、MathML | 本阶段原始文档不放行。 |
| on*、srcdoc、contenteditable、任意 data-*、任意 id/class | 移除；不能伪造产品按钮、资源索引或界面标识。 |
| srcset、picture、video、audio | 本阶段不支持，不触发自动加载；给出局部提示。 |

先清洗原始 HTML，再由可信 renderer 生成产品需要的命名空间和索引。最终输出再做允许集合检查；原始文档不能借产品允许的 data-copy-id 或 data-link-id 伪造行为。

不扩大 CSP 执行权限。调整宽度和主题用可信代码更新 CSSOM 或受控样式表，不依赖文档行内 style；不启用 unsafe-eval、文档脚本或本地 HTTP 桥。

### 12.4 代码与资源

围栏代码和缩进代码继续共享复制逻辑。代码内容超过高亮预算时保留完整可复制文本，只省去语法高亮并显示局部状态。

本地 PNG、JPEG、GIF、WebP、BMP 以真实文件位置为基准解析。保留同级、子级、合法 ../、中文、空格、百分号和字面井号路径。URL fragment 和路径字符分别处理。

图片在后台加载，正文不等待所有图片成功才展示。资源消息绑定内容版本和资源索引，旧结果只释放引用。首屏资源优先，其余按视口附近调度；图片加载失败保留 alt 占位。

本地文档不自动读取 UNC 图片；UNC 文档只自动读取同服务器、同共享内图片。执行读取前复核规范目标。网络网页显式点击仍交系统默认浏览器。

## 13. 页面协议、版本和交互状态

### 13.1 页面消息封装

~~~typescript
interface PageEnvelope<T> {
  protocolVersion: 2;
  token: string;
  panelId: string;
  documentId?: string;
  type: string;
  loadRequestVersion?: number;
  contentVersion?: number;
  resourceRevision?: number;
  navigationRequestId?: number;
  payload: T;
}

interface ReaderPayload {
  documentId: string;
  path: string;
  loadRequestVersion: number;
  contentVersion: number;
  fingerprint: string;
  encoding: TextEncoding;
  byteLength: number;
  rendered: Omit<RenderOutput, 'html'>;
  warnings: string[];
}

interface PositionSnapshot {
  documentId: string;
  panelId: string;
  contentVersion: number;
  sequence: number;
  headingId?: string;
  headingText?: string;
  blockId?: string;
  blockOrdinal?: number;
  sourceLine?: number;
  blockOffsetRatio: number;
  textBefore?: string;
  textAfter?: string;
  progressRatio: number;
}
~~~

position 不带墙钟时间作为排序依据。服务通过会话、panel、lease、sequence 和接收顺序判断新旧。跨服务重登重新分配会话写入代数，旧连接缓存不能覆盖新位置。

### 13.2 消息动作

| 方向 | 动作 | 核心约束 |
| --- | --- | --- |
| 页面到扩展 | ready | 同一页面初始化；携带页面协议和能力。 |
| 页面到扩展 | open、newWindow、showRecent、showSettings、showDrop | 固定命令，无任意命令名或 Shell 字符串。 |
| 页面到扩展 | refresh、cancelLoad、selectEncoding | 仅操作所属文档，校验读取请求版本和编码枚举。 |
| 页面到扩展 | link、copy | 当前显示内容版本及权威数组索引。 |
| 页面到扩展 | position、navigation、preferencesPatch | 校验范围、来源和序号，不接受任意目标文件写入。 |
| 页面到扩展 | domReady、layoutSettled | 分别表示正文已写入和本次有界布局校准完成。 |
| 扩展到页面 | bootstrap、viewState、preferences、historyState | 当前页面基础状态和单调版本。 |
| 扩展到页面 | loading、render、resource、error、stale | 区分读取尝试与当前成功内容；旧尝试不能覆盖新状态。 |
| 扩展到页面 | restorePosition、jump、copyResult | 必须绑定显示内容和最新导航请求。 |

DOM 可读回执足够确认文档打开；图片迟到不阻断全局占用确认。layoutSettled 只说明本轮有界等待结束，不承诺未来永远不再改变高度。

domReady 必须在该版本完整正文挂载后发送；资源消息另带 resourceRevision。所谓 DOM 可读并不证明所有图片已解码，不使用首个片段的绘制回执冒充整篇文档已完成。

### 13.3 查找与活动文档

工作台切换文档时，旧页收到 inactive，新页收到 active。两者先清除旧查找词、匹配和活动匹配；切换前页面位置已缓存。窗口失焦但活动文档未变不等于切换文档，不清空当前查询。

刷新同一文档时保留查询词，新的正文 DOM 就绪后重算；重算前清除旧 Range。读取失败显示旧快照时，查询仍绑定旧快照版本，不能把失败请求版本冒充可搜索内容。

## 14. 树形大纲实现

### 14.1 树构建算法

从 Heading 有序数组建立树，维护一个层级栈：

1. 每个标题到来，弹出所有层级大于等于当前标题的栈顶。
2. 栈不空则加入栈顶 children；栈为空则加入根。
3. 当前标题入栈。
4. 一级直接跳到四级时，四级作为最近较浅标题的子项；不伪造二级、三级标题。

节点状态由 id、children、expanded、matchesFilter、hasMatchingDescendant 组成。选择状态与展开状态分开，当前章节折叠时突出最近可见祖先。

### 14.2 过滤与折叠

- 过滤仅匹配当前文档标题，默认不区分大小写。
- 保留匹配节点的祖先，临时展开其祖先链，不修改用户原有折叠状态。
- 清空过滤恢复过滤前展开集合。
- 提供全部展开、全部折叠和默认展开层级 1 至 6 或全部。
- 长标题采用换行或截断，始终有完整 title/可访问名称。
- 刷新后按语义 ID、标题文本和序号尽量迁移展开状态；已删除节点清理。
- 大纲面板以可拖动分隔条改变宽度，并提供键盘调宽；隐藏状态保留上次宽度。

### 14.3 当前章节与可访问性

滚动后每帧最多更新一次当前章节。使用缓存的标题位置和二分查找，布局变化时更新几何缓存；避免每次滚动遍历所有标题并逐个触发布局读取。

跟随开启时仅把当前大纲项滚到可见区，不改变正文滚动位置。点击大纲是显式章节导航，进入历史；由正文滚动触发的大纲高亮不再触发跳转。

采用树形键盘模型：上下移动可见节点、左右折叠展开、Enter 定位正文。维护 aria-expanded、aria-level、aria-current 和焦点；隐藏子树中的按钮不保留可 Tab 进入状态。

## 15. 自有文档内查找实现

### 15.1 查询语义

| 项目 | 规定 |
| --- | --- |
| 输入 | 普通文字，最长 256 个 UTF-16 单位；默认忽略大小写，可切换大小写敏感。 |
| 正则 | 不提供正则和全词模式，按字面匹配。 |
| 范围 | 当前可见正文；覆盖段落、列表、表格单元和代码。 |
| 排除 | 工具栏、大纲、查找条、复制按钮文字、隐藏内容和高亮绘制层。 |
| 跨节点 | 同一正文文本块内可跨 strong、em、code 等内联节点匹配。 |
| 跨块 | 不把不同段落或不同表格单元拼成不存在的连续短语。 |
| 重叠 | 默认非重叠匹配；与浏览器常见查找语义一致。 |
| 大量匹配 | 最多保留 5,000 处；超出显示“超过 5,000 处，请缩小关键词”，不能显示为精确总数。 |

### 15.2 文本映射

FindController 为每个正文块遍历 Text 节点，构造 text 和 segment 数组：

~~~typescript
interface TextSegment {
  node: Text;
  start: number;
  end: number;
}

interface FindMatch {
  blockId: string;
  start: number;
  end: number;
  range: Range;
}
~~~

索引建立按约 8 毫秒时间片分段执行。输入合并初值 120 毫秒，每次查询带 queryRevision；新输入、正文版本变化、切标签和关闭使旧计算失效。

匹配在原字符串上产生 UTF-16 偏移，再映射到 Text 节点，不能先整体 toLowerCase 后直接拿偏移套回原文。可使用转义后的字面正则和 Unicode 标志；测试大小写转换长度差异、代理对和中文。

### 15.3 高亮与定位

首选实际浏览器支持的 CSS Custom Highlight API，默认匹配和当前匹配使用不同颜色。能力不满足时使用独立 Range 矩形绘制层；该层不参与文本索引、选择或布局，只绘制视口附近和当前匹配，设置 pointer-events: none。

高亮不使用正文整段 innerHTML 字符串替换，不插入破坏链接、表格或代码复制的标签。下一处/上一处循环定位，显示当前序号与总数；回绕时通过状态区域说明。

空输入清除全部匹配；无结果显示“未找到”。查找条关闭后清除高亮，查询不持久化。details 展开或折叠后重新计算可见文本索引。

查找定位不为每次 Enter 添加一个永久历史项；第一次离开阅读位置时保留一个临时返回点，关闭查找不强行跳回。显式章节和文档链接仍按正常导航规则处理。

## 16. 阅读位置、布局恢复和阅读进度

### 16.1 位置采集

PositionController 从视口顶部附近的实际正文块采集 PositionSnapshot，同时保存章节 ID/文字、块 ID/序号、源行和最多前后各 64 字符的文本上下文。

blockOffsetRatio 是视口顶部在当前块高度中的比例，范围 0 至 1。progressRatio 是整篇进度，只作为显示和最后回退；不能继续以整篇百分比作为主要恢复依据。

滚动每约 200 毫秒更新一次内存快照，结束滚动、窗口失焦、切标签、链接跳转前和关闭前补交最新快照。服务按约 1 秒节流写数据库；关闭、明确跳转和刷新前需要提交确认。

如果关闭来不及收到页面回应，使用最近已收到的快照。快照迟到不能覆盖更高 sequence；页面重建后由扩展继续该面板序列，不从零写回旧状态。

自动恢复尚在执行时，临时初始滚动位置标为 provisional，不覆盖已有持久位置。布局恢复完成或用户主动接管阅读后，才提交最终有效快照；避免重开页面先把“文首”写回数据库而丢失原记录。

### 16.2 恢复算法

| 条件 | 恢复方式 |
| --- | --- |
| 内容指纹相同且块存在 | 直接使用块和块内比例。 |
| 内容变化，章节及附近上下文仍存在 | 按章节文字、邻近标题、原序号定位候选，再用文本上下文确定正文块。 |
| 原章节删除，上下文仍存在 | 在邻近源行或原序号附近寻找上下文；不存在则退到最近有效章节。 |
| 块与上下文都失效 | 按邻近源行对应块定位；最后使用有界整篇进度。 |
| 无历史记录 | 文首。 |

重复标题不能只因旧 id 仍存在就假定同一章节；内容变化时需要交叉核对标题文字、相邻结构或上下文，避免在前方插入同名标题后跳错。

恢复使用第 6 节的打开优先级。显示了旧快照时按旧快照的指纹和块图恢复，不能混用新文件元数据。

### 16.3 LayoutController

LayoutController 跟踪：

- 内容 DOM 是否就绪。
- 首屏和恢复目标附近的本地图片 load/error。
- document.fonts.ready、窗口尺寸、大纲宽度和阅读设置变化。
- ResizeObserver 产生的尺寸变化。
- 当前 contentVersion、layoutRevision 和 navigationRequestId。

先尽快恢复一次，再在有限等待内校准：初始等待上限 2 秒，最多 3 次自动重定位。懒加载的远处图片不阻塞全篇完成；迟到布局事件更新缓存，但不无限延长原恢复请求。

wheel、触摸滚动、滚动条拖动及正文导航键表示用户已主动阅读，递增交互代数，停止原恢复任务。程序自己的 scrollTop 或 scrollIntoView 不被误判为用户操作。

主题、字体和宽度变化前采集当前位置，排版变化后按同一位置重建；若期间用户已经滚动，就保留用户新位置。查找、显式章节跳转的请求编号同样高于旧恢复请求。

## 17. 文内和跨文档后退、前进

### 17.1 导航数据

~~~typescript
interface ReadingLocation {
  documentId: string;
  path: string;
  preferredOwnerWindowId?: string;
  position?: PositionSnapshot;
  fragment?: string;
}

interface NavigationHistory {
  entries: ReadingLocation[];
  cursor: number;
  revision: number;
}
~~~

每个窗口维护最多 100 个位置的导航历史，由 Host 统一执行状态变化，窗口仅接收结果。导航历史属于运行期状态；重启不自动回放。

### 17.2 普通跳转

1. 点击章节、大纲或文档链接前，采集来源位置。
2. OpenRouter 完成目标打开/激活和定位；失败不改变历史 cursor。
3. 用最新来源快照更新当前历史位置，再追加成功目标；新跳转删除当前位置之后的前进分支。
4. 相同位置的重复点击合并，不新增历史项。普通滚动仅更新当前位置，不每滚一下追加记录。
5. 页面和服务使用 navigationRequestId/revision，阻止较慢的旧导航覆盖新操作。

### 17.3 跨窗口交接

目标已经在其他窗口打开时，沿用原所有者，不搬移标签。把来源历史前缀、来源位置及成功目标组成新的历史快照，交给目标窗口；来源窗口保留自身原有上下文。

用户在目标窗口后退时，历史回放通过 OpenRouter 激活仍存活的来源窗口，否则在当前窗口重开来源文件。把完整历史快照和新的 cursor 一并交给实际接收窗口，保留前进路径。不会在两个窗口之间共享一个可被异步同时修改的 cursor。

每次转交是一个有编号的导航事务。源、目标窗口只接受匹配 revision 的结果；后台窗口缓存的旧历史不能反向覆盖活动窗口的新历史。

### 17.4 历史回放

- origin 为 history，并带 replay 标记；成功后只移动 cursor，不再追加一条“新的导航”。
- 目标仍打开时按明确历史位置定位；目标已关闭时显式重开。
- 失效记录显示原因，cursor 不静默移动；提供“跳过该记录”按钮，用户选择后才继续。
- 文件内容已变化时采用第 16 节回退算法，并说明位置已调整。
- 手动恢复最近关闭属于 restore：未开文件恢复关闭时位置；已开文件普通激活保留当前有效位置。

## 18. 持久状态、最近阅读和最近关闭

### 18.1 存储选择

采用 Microsoft.Data.Sqlite，由 Host 单点写入。扩展不得自行打开数据库或分别覆盖共享 JSON 文件。SQLite 事务用于将相关状态一次提交，避免关闭记录、位置和最近阅读部分成功。

选择依据：[Microsoft.Data.Sqlite 事务](https://learn.microsoft.com/en-us/dotnet/standard/data/sqlite/transactions)。NuGet 精确版本与选定 .NET 固定，原生 SQLite 依赖列入发行清单并验证自包含包。

初始化使用 foreign_keys=ON、journal_mode=WAL、synchronous=FULL，写入事务保持短小；不在事务中等待 IPC、文件打开或 UI。

### 18.2 初始表结构

以下为 schema version 1；JSON 字段仍需要服务侧结构和长度校验。

~~~sql
CREATE TABLE documents (
  document_id TEXT PRIMARY KEY,
  canonical_path TEXT NOT NULL,
  canonical_uri TEXT NOT NULL,
  display_name TEXT NOT NULL,
  identity_mode TEXT NOT NULL,
  identity_json TEXT,
  updated_at INTEGER NOT NULL
);
CREATE TABLE aliases (
  canonical_uri TEXT PRIMARY KEY COLLATE BINARY,
  document_id TEXT NOT NULL REFERENCES documents(document_id),
  updated_at INTEGER NOT NULL
);
CREATE TABLE positions (
  document_id TEXT PRIMARY KEY REFERENCES documents(document_id),
  fingerprint TEXT NOT NULL,
  position_json TEXT NOT NULL,
  writer_generation TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE recent (
  document_id TEXT PRIMARY KEY REFERENCES documents(document_id),
  read_order INTEGER NOT NULL UNIQUE,
  read_at INTEGER NOT NULL
);
CREATE TABLE closed (
  record_id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(document_id),
  position_json TEXT,
  closed_order INTEGER NOT NULL UNIQUE,
  closed_at INTEGER NOT NULL
);
CREATE TABLE encoding_preferences (
  document_id TEXT PRIMARY KEY REFERENCES documents(document_id),
  encoding TEXT NOT NULL CHECK (encoding IN ('utf-8','gbk','gb18030')),
  updated_at INTEGER NOT NULL
);
CREATE TABLE preferences (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  revision INTEGER NOT NULL,
  values_json TEXT NOT NULL
);
CREATE TABLE requests (
  request_id TEXT PRIMARY KEY,
  request_hash TEXT NOT NULL,
  state TEXT NOT NULL,
  intent_json TEXT NOT NULL,
  result_json TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE pending_launches (
  session_id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(request_id),
  launch_json TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
PRAGMA user_version = 1;
~~~

请求重试需比较 request_hash；相同 ID 携带不同参数返回 REQUEST_ID_CONFLICT。短期请求默认保留 24 小时并限制数量；未完成、仍有存活会话或待确认窗口的记录不能因 TTL 清掉去重依据。

pending_launches 只用于核对尚未完成的显式启动请求，不是开机或重启恢复清单。服务正常结束后不根据这些记录建立阅读窗口。

### 18.3 最近阅读规则

- 只在成功正文可读且成为实际阅读目标后更新；取消、预检和失败不产生虚假记录。
- 以递增 read_order 排序，时间只用于显示，不依赖系统时钟变化决定顺序。
- 默认最多 100 条，显示文件名和可区分同名的路径。
- 点击记录走 OpenRouter；已开目标直接激活。
- 路径失效显示原因，允许移除记录；不能搜索并打开同名替代文件。
- 支持清空最近阅读。清空最近列表不默认删除每篇阅读位置；“清除全部阅读数据”需要单独明确操作。

### 18.4 最近关闭规则

默认保留 20 条，以 closed_order 排序。用户关闭正文标签或窗口时，位置和关闭记录在同一事务提交。候选重复面板、起始页、初次失败面板和服务异常断连不生成普通关闭记录。

恢复时重新校验文件和身份。成功后移除相应关闭记录；失败保留并显示错误。与运行期已打开目标复用，不以旧关闭位置覆盖其当前有效位置。

### 18.5 损坏、迁移和回退

迁移前使用 SQLite 备份接口生成一致快照，不能只复制正在使用的 reader.db 而漏掉 WAL。备份最多保留三个成功版本及一个失败现场。

版本迁移在事务中完成。未知未来 schema 返回明确不兼容，不能清空数据库重建。数据库损坏时保留原文件，提示从备份恢复或显式建立新状态库；源文档仍不写入。

任何缓存清理与状态清理分开。日志轮转或会话回收不能误删 reader.db、源文件或仍存活会话。

## 19. 阅读设置与跨窗口同步

### 19.1 偏好模型

~~~typescript
interface ReaderPreferences {
  schemaVersion: 1;
  theme: 'system' | 'light' | 'dark';
  fontFamily: string;
  fontSizePx: number;
  lineHeight: number;
  contentMaxWidthPx: number;
  outlineVisible: boolean;
  outlineWidthPx: number;
  outlineExpandDepth: 1 | 2 | 3 | 4 | 5 | 6 | 'all';
  outlineLongTitle: 'wrap' | 'ellipsis';
  outlineFollow: boolean;
}
~~~

| 字段 | 初始默认 | 合法范围或规则 |
| --- | --- | --- |
| theme | system | 跟随工作台、浅色、暗色。 |
| fontFamily | system-ui | 最长 128 字符；拒绝控制字符、URL 和额外 CSS 声明。 |
| fontSizePx | 16 | 12 至 32。 |
| lineHeight | 1.75 | 1.2 至 2.4。 |
| contentMaxWidthPx | 980 | 480 至 1600，窄窗口取实际可用宽度。 |
| outlineVisible | true | 隐藏时正文扩展，保留旧宽度。 |
| outlineWidthPx | 240 | 160 至 480，并保证正文最小可用区域。 |
| outlineExpandDepth | all | 对新文档默认展开；不覆盖当前手动折叠。 |
| outlineLongTitle | wrap | 换行或截断。 |
| outlineFollow | true | 仅跟随大纲选中项，不自动滚动正文。 |

### 19.2 更新协议

设置页提交 patch 和 baseRevision；Host 校验并按字段合并，分配新 revision 后广播。并发修改不同字段可顺序合并；同一字段以服务接收的最后一次有效修改为准，回执带最终值。

页面只接受更高 revision，不把收到的广播再次写回服务。输入调节可本地预览，拖动和连续输入约 150 毫秒合并提交；失焦时提交最终值。

恢复默认仅作用于阅读偏好，不删除历史、编码记录或高级用户配置。编码覆盖是每文档状态，不混入全局主题设置。

### 19.3 主题和布局

字体、字号、宽度等通过可信 CSS 变量/CSSOM 应用。浅色、暗色及代码高亮的选择依据最终阅读主题，不继续只检查工作台 class。高对比度模式保留明确焦点和查找对比度。

每次改变影响排版的偏好前捕获位置，再交 LayoutController 校准；不把全篇滚动比例作为唯一恢复办法。

## 20. 外部自动刷新与一致性

### 20.1 监听范围

RefreshController 仅监听已打开文档和实际引用资源。对每个规范父目录建立共享监听，维护具体目标文件白名单和引用计数；不递归扫描文档目录。

文件事件只是变化提示。结合目标重查、内容指纹和窗口重新激活时复核，处理 rename、原子替换、丢事件和监听器失效。UNC 不保证事件完整，按活跃状态进行有界轮询。

初始事件合并窗口为 250 毫秒，最长合并等待 1 秒。多次事件只保留最新待读取任务，不无限堆积解析。

### 20.2 刷新事务

1. 保存当前阅读位置、查询词和大纲展开状态。
2. 增加 loadRequestVersion，取消上一个读取/渲染任务。
3. 只读获取字节，解码并生成新内容指纹；未变化可结束读取状态。
4. 在受限工作线程生成同版本正文、块映射、大纲和引用。
5. 以单次 render 提交成功正文；递增 displayedContentVersion，替换旧索引。
6. 重建大纲及查找，加载对应版本资源，按位置优先级恢复。
7. 标记成功读取时间；若中途有更新请求，旧结果只释放资源。

正文、标题数据、复制数组和链接数组必须属于同一个成功内容版本。查找重算允许稍后完成，但期间不能展示旧版本匹配。

刷新时在脱离页面的 DocumentFragment 中分批构建新正文，完成后一次替换旧内容根。提交之前原 DOM 和索引仍代表旧快照；失败或取消只回收待提交片段。提交后按用户此时最新的 queryRevision 重算查找，不把刷新开始时捕获的旧查询覆盖用户后来输入的新词。

### 20.3 原子保存、删除和资源变化

- 短暂 ENOENT 按 50、150、350 毫秒有界重查，避免把原子保存间隙立即当作永久删除。
- 持续不存在或不可读时保留旧快照，顶部明确显示“旧快照”和最后成功读取时间。
- 旧快照仍支持复制、查找和文内跳转；外链和跨文档请求重新检查目标。
- 文件恢复后自动重试，并保持原面板和 documentId。
- 只改图片时增加 resourceRevision，重新读取对应资源并校准布局，不重置查询词或章节。
- 原子替换改变文件标识时向 Host 更新身份，保留当前规范路径的会话归属。
- 手动刷新立即发起同一流程，并可中止本次加载；不启动第二套刷新实现。

## 21. 缓存、隐藏标签、资源预算和取消

### 21.1 隐藏标签

R1 将只读 Provider 的 retainContextWhenHidden 设为 false，依靠扩展会话快照和页面 getState/setState 重建。不要设计“运行时给某几个面板改变该创建选项”的方案。

隐藏页面销毁不等于文档关闭，不释放文件占用。再次可见时 ready 读取当前会话缓存，恢复位置和偏好，查找词按切换规则清空。

缓存成功渲染结果，而不是自动重新打开文件。内存不足时可把仍打开文档的只读快照转到本会话受限缓存；文件在磁盘失效时仍能明确展示旧快照。关闭面板释放快照引用，崩溃遗留按存活进程核对后回收。

VS Code 对页面状态保存和隐藏上下文的说明见 [Webview Persistence](https://code.visualstudio.com/api/extension-guides/webview#persistence)。

### 21.2 图片缓存

缓存放在产品目录，文件名采用经验证内容的摘要，不使用未经清洗的相对路径。每篇文档独立授权子目录，Webview 的 localResourceRoots 只包含产品前端资产和当前文档缓存。

复用同一图片的资源引用，不重复 base64 复制到每个 payload。保留 MIME、尺寸、字节、动画信息和引用计数。关闭、替换、失败和版本淘汰都释放资源引用。

初始缓存总配额 256 MiB；有引用资源不能被后台清理。超额先移除无引用的最旧项，仍无法满足时明确不加载新增资源。路径检查必须确保清理目标在 cache 或已确认失效的 sessions 内。

### 21.3 初始输入预算

下列为待实测校准的 R1 初始参数，不是本次已测性能结论。

| 项目 | 初始值 | 触发处理 |
| --- | --- | --- |
| 文档直接加载 | 不超过 5 MiB | 正常完整管线。 |
| 预检查提示 | 超过 5 MiB | 显示读取/解析进度和取消。 |
| 保护确认 | 超过 20 MiB，或单行超过 256 KiB UTF-8 字节 | 说明耗时与预算，用户确认后继续受控完整解析。 |
| 文档硬字节上限 | 64 MiB | 明确拒绝，不截断。 |
| 解码后字符上限 | 32,000,000 UTF-16 单位 | 明确保护失败。 |
| 解析 token | 200,000，含子 token | 超出显示结构预算错误。 |
| 标题 | 10,000 | 超出显示结构预算错误。 |
| HTML 输出 | 16 MiB UTF-8 字节，并校验实际节点数 | 超出停止页面挂载。 |
| 高亮单块 | 32,768 UTF-16 单位 | 完整代码保留，仅不高亮。 |
| 渲染线程 | 普通 3 秒，保护确认后最多 10 秒 | 超时等待 terminate 完成后报错。 |
| 渲染并发 | 每窗口 1 个，全局初值 2 个运行任务 | Host 发放可回收 permit；单文档仅保留最新请求。 |
| 实际正文 DOM | 至多 200,000 个节点 | 分批挂载时计数；超预算明确报错并保留旧快照。 |
| 图片单文件 | 2 MiB | 超额局部占位。 |
| 单图尺寸/画布 | 单边 8,192、1,600 万像素 | 超额局部占位。 |
| 动画 | 至多 60 帧且估计解码量不超过 64 MiB | 超额不自动播放，给出资源受限提示。 |
| 每文档资源 | 100 个引用、总原始字节 16 MiB、估计解码量 128 MiB | 超额局部占位。 |

将上限集中在 limits.ts 与发布配置，读取端、渲染入口、线程和页面保持一致。不能只放大 readBounded 上限而忘记 worker-client 原有的 2 MiB 检查。每个正常验收样本仍必须完整呈现，保护提示不能代替通过。

渲染 permit 绑定 session、任务和过期时间，任务结束、取消、断连确认和进程退出均回收。等待 permit 时显示排队，不占用服务总锁；图像解码和整个 VS Code 的内存仍需单独测量。

单行字节与 JavaScript 字符是不同量，分别命名和检查。image-size 只检查画布，不足以证明动画帧预算；增加有界 GIF/WebP 元数据检查，无法判定的动画不自动解码。

### 21.4 取消和网络 I/O

本地读取循环前后继续检查 AbortSignal，解析超时必须真正终止工作线程。大 DOM 按完整块分批挂载，每批检查内容版本和取消；不能把任意 HTML 字符串截成片段后分批 innerHTML。

UNC 的系统读取可能长时间不返回。路径探测及 UNC 读取放入本产品短时 I/O 辅助进程，父进程使用硬超时并可结束该辅助进程；不能把 Promise.race 或 AbortSignal 描述为强制中断 OS 调用。

ReadWorker 只接收本次请求白名单路径和限额，经独立标准流回传元数据和有界字节；不执行任意命令，不写源文件。默认探测预算 5 秒、UNC 读取 15 秒，可取消和手动重试。辅助进程退出不影响服务、其他文件或普通 VS Code。

## 22. 只读、安全和诊断规则

1. 所有 Markdown 和本地资源读取使用只读句柄；状态、缓存和日志只在产品目录。
2. 页面消息动作、参数和大小有白名单；随机 token 不代替字段校验。
3. 标题、路径、错误、最近阅读和过滤结果用 textContent；只有经过渲染与净化的正文进入受控 HTML 挂载。
4. 默认 CSP 拒绝；仅允许本地可信脚本、样式和受限图片缓存；connect-src、frame-src、form-action、base-uri 不放行。
5. 外部网站只允许 http/https；command、javascript 等可执行协议拒绝。其他文件类型明确说明，不自动交给未知程序。
6. 复制代码从当前成功版本的权威数组读取；复制成功提示不能覆盖旧快照或读取错误。
7. 源文档的安全 HTML、disabled 任务框和正文均不提供编辑、粘贴写入、保存或表单提交。
8. 正常阅读不显示文件树、终端、调试和源码。用户显式重新打开为其他编辑器属于工作台边界，不能声称扩展控制所有内置命令。
9. 日志默认记录请求编号、错误码、耗时和状态，不记录正文、搜索词、文本上下文、页面 token 或完整 IPC 内容。
10. 诊断导出包含版本、安装形态、能力检测和最近错误，用户主动导出后才写指定目标；自动日志不能输出认证材料。

权限、CSP 与净化遵循 [VS Code Webview 安全建议](https://code.visualstudio.com/api/extension-guides/webview#security)。实际不写回仍需用源文件、资源哈希和目录清单验收，不能只通过关键词搜索证明。

## 23. 按文件实施的职责和关键接口

### 23.1 Host 文件

| 文件 | 必须实现的接口或行为 | 不可遗漏的异常 |
| --- | --- | --- |
| Program.cs / Arguments.cs | 模式分派、参数校验、STA UI、取消和退出码。 | 未知参数、空路径、相对路径、引号与井号、混用 fragment。 |
| CodeLocator.cs | FindCandidatesAsync、ValidateAsync、SaveExplicitSelection。 | 路径失效、便携 data、架构/渠道错误、缺版本文件。 |
| SessionLauncher.cs | PrepareSessionAsync、StartAsync、WaitForRegistrationAsync。 | 进程提前退出、扩展未就绪、启动超时、迟到登记。 |
| SettingsTemplate.cs | 生成每会话受管理配置，合并用户覆盖，检查管理键。 | 错误 JSONC、策略覆盖、未知键、版本类型差异。 |
| FrameCodec.cs / PipeConnection.cs | ReadFrameAsync、串行 SendAsync、断连和关闭。 | 半包、粘包、错误长度、无效 UTF-8、写入并发。 |
| PipeServer.cs / ServiceLoop.cs | 当前用户选主、连接、事件串行化、空闲退出。 | 接受与排空竞态、重复服务、提权不匹配。 |
| FileIdentityService.cs | ProbeAsync、ResolveAliases、RefreshIdentity。 | 硬链接、大小写目录、原子替换、UNC 及超时。 |
| OpenRouter.cs / DocumentClaims.cs | OpenBatchAsync、Claim、Confirm、Release。 | 并发、失败释放、旧租约、目标窗口退出。 |
| WindowRegistry.cs / WindowActivation.cs | 登记、心跳、HWND 核验、前置和实际激活确认。 | PID 复用、失焦、最小化、平台拒绝前台。 |
| NavigationService.cs | CommitNavigation、Back、Forward、交接历史快照。 | 失败不入栈、回放不入栈、分支与旧 revision。 |
| StateStore.cs / Migrations.cs | 事务化状态、请求幂等、备份和迁移。 | WAL、锁、损坏、未来 schema、磁盘写入失败。 |
| FileAssociation.cs / DropWindow.cs | 当前用户注册、快捷方式、真实文件拖放。 | 误删其他关联、目录混合输入、Shell 多进程。 |
| ReadWorker.cs | 白名单路径探测和 UNC 有界读取。 | 硬超时、取消、无效返回、父进程消失。 |

### 23.2 扩展核心接口

~~~typescript
type CandidateClaim =
  | { kind: 'granted'; owner: ReaderOwner }
  | { kind: 'reuse'; owner: ReaderOwner }
  | { kind: 'pending'; reservationId: string }
  | { kind: 'blocked'; error: ReaderError };

interface BatchResult {
  batchId: string;
  items: Array<{
    path: string;
    status: 'opened' | 'reused' | 'failed' | 'cancelled';
    documentId?: string;
    owner?: ReaderOwner;
    error?: ReaderError;
  }>;
  lastSuccessfulDocumentId?: string;
}

interface HostClient {
  connect(): Promise<void>;
  registerReaders(): Promise<void>;
  openBatch(batch: OpenBatch): Promise<BatchResult>;
  claimCandidate(path: string, panelId: string): Promise<CandidateClaim>;
  confirmOpen(owner: ReaderOwner, contentVersion: number): Promise<void>;
  release(owner: ReaderOwner, reason: 'close' | 'failure'): Promise<void>;
  flushPosition(owner: ReaderOwner, snapshot: PositionSnapshot): Promise<void>;
  dispose(): void;
}

interface DecodeService {
  decode(bytes: Uint8Array, encoding?: TextEncoding): DecodedDocument;
}

interface LayoutController {
  capture(): PositionSnapshot | undefined;
  restore(position: PositionSnapshot, navigationRequestId: number): Promise<void>;
  invalidate(reason: 'content' | 'resource' | 'resize' | 'preferences'): void;
  cancelRestore(): void;
  dispose(): void;
}
~~~

CandidateClaim 的 reuse 是正常转交结果，Provider 激活所有者并关闭候选，不弹失败提示；pending 等待同一预留结果；blocked 展示业务错误。只有 granted 可以继续读取和确认本面板，不把复用分支伪装为本窗口授权。传输异常与这些业务结果分别处理。

### 23.3 扩展与页面文件

| 文件 | 主职责 | 最少验证 |
| --- | --- | --- |
| extension.ts | 注册 Provider、命令、活动上下文，建立 HostClient。 | 普通开发环境不会被修改；断连和停用可释放。 |
| reader-provider.ts | 真实 URI 与授权面板，候选去重，生命周期。 | 未授权不读正文；关闭时不事后询问位置。 |
| reader-session.ts | 当前成功快照、尝试版本、租约、位置序号、资源版本。 | 旧快照与新失败分离；旧回执不污染。 |
| open-router.ts | 页面打开意图转为 Host 请求。 | 所有受支持入口只走一套规则。 |
| readonly-file-service.ts | 只读、有界、取消和网络辅助进程。 | stat 后增长、取消、二进制、超限。 |
| decode-service.ts | 严格解码和编码覆盖。 | BOM、GBK、GB18030 四字节、错误序列。 |
| markdown-plugins.ts / html-policy.ts | 固定插件、安全标签、引用重写。 | 脚本/事件/协议/假按钮不生效。 |
| render-worker.ts / worker-client.ts | 同次 token 输出、队列、超时和实际终止。 | 无返回任务可终止；阈值与读取端一致。 |
| resource-service.ts | 合法相对图片、缓存、预算和引用释放。 | ../、失效资源、重复引用、UNC 隔离。 |
| refresh-controller.ts | 监听合并、版本淘汰和快照错误。 | 原子保存、删除恢复、快速连续改写。 |
| reading-state-client.ts | 位置、最近阅读、关闭和导航的单点提交。 | 未确认写盘可重试，不乱序覆盖。 |
| ui/main.ts / shell.ts | 页面状态、工具栏、内容挂载、焦点和消息。 | 空起始页、错误页、active/inactive、CSP。 |
| outline-controller.ts | 树、过滤、展开状态、当前章节。 | 跳级、重复、长标题和无匹配。 |
| find-controller.ts | 文本映射、查询、Range、高亮及定位。 | 跨内联、代码、中文、刷新和切换。 |
| position-controller.ts / layout-controller.ts | 位置采集、恢复、资源布局和用户干预。 | 插入内容、删章节、迟到图片、主动滚动。 |
| preferences-controller.ts / home-controller.ts | 偏好、最近阅读、关闭恢复和设置。 | 多窗口广播、重启保留、失败记录。 |

## 24. 编码顺序与每步交付

每步形成可运行提交。先通过该步必要检查，再进入下一步；测试数量以真实新增用例为准，不预先写通过数量。

| 批次 | 编码任务 | 当步交付与通过条件 |
| --- | --- | --- |
| C00 | 修复 docs 迁移路径、附录脚本和真实文档测试。 | P0 基线可重建；旧检查实际重跑并记录。 |
| C01 | 锁定开发环境和 Host 运行时；构建最小 EXE、原生窗口和管道样例。 | 本人电脑可运行自包含 Host；记录 VS Code、Windows、架构和安装形态。 |
| C02 | 实现 Host 选主、帧协议、ServiceLoop、SQLite schema 和启动登记。 | 两客户端只得到一个服务；协议错误不会使服务退出；空闲结束。 |
| C03 | SessionLauncher、CodeLocator、隔离配置、发行扩展加载和起始页。 | 双击 EXE 可启动，最终用户不需要开发命令；失败明确。 |
| C04 | 接入 Host 路由、身份、预留/确认/释放、批量和窗口激活。 | 两窗口并发同文档只出现一份有效正文；同名不同文件正常。 |
| C05 | 拆分基础渲染、任务列表、安全 HTML、正文块和资源缓存。 | 正常 Markdown、复制、相对图片和局部错误通过；没有公式/图表库。 |
| C06 | 页面协议、位置快照、布局恢复和隐藏页面重建。 | 切换保位；重建不回文首；迟到资源不覆盖用户滚动。 |
| C07 | 大纲树、折叠、过滤、长标题、宽度与键盘。 | 当前章节、点击和过滤状态一致。 |
| C08 | 自有查找、范围映射、高亮和快捷键。 | 当前文档可查、可定位、可清除；代码复制不受影响。 |
| C09 | 导航历史、最近阅读、最近关闭和位置事务。 | 文内/跨窗后退前进；重启空页，手动重开恢复。 |
| C10 | 只读编码选择、完整阅读设置和多窗口同步。 | 解码不改字节；偏好即时生效且跨重启。 |
| C11 | 自动刷新、原子保存、资源变化和旧快照恢复。 | 正文/大纲/查找/位置同版本，删除和恢复明确。 |
| C12 | 用户文件关联、桌面入口、专用拖放窗口。 | 资源管理器、窗内选择和原生拖放都进入统一路由。 |
| C13 | 输入保护、UNC 辅助进程、缓存回收和长时间运行。 | 大输入可取消，服务不被系统 I/O 拖死，资源不持续累积。 |
| C14 | 离线打包、升级/回退、使用说明和完整验收。 | R1 验收矩阵全部必需项有证据；产物可重新安装运行。 |

最早可供用户试用的节点为 C03 至 C04 完成：独立入口、真实文件、基础只读和全局路由已经贯通。阅读交互完整试用节点为 C09，R1 交付节点为 C14。

### 24.1 原型到发行版的切换

1. 保留既有 P0 测试入口，先抽取单窗协调适配器，避免一次改掉全部 UI 和启动链路。
2. Host 接口通过后切换到生产协调器；生产连接失败必须显示状态，不能静默退到各窗口独立 Map。
3. 开发模式仍可通过单窗适配器运行，但 UI 和诊断必须标明“开发单窗模式”。
4. 当前扩展内部标识先保持 local-vscmdr.vscmdr-prototype，以免清单、集成入口和发布加载出现混用；显示名称可改为 VscMdr。
5. 需要改内部标识时，单独处理状态命名、加载检查及测试，不把改名夹在阅读功能中。

## 25. 构建、依赖和发行包

### 25.1 开发依赖

| 部分 | 使用方式 |
| --- | --- |
| 扩展 | 继续固定 TypeScript、esbuild、markdown-it、highlight.js 和 image-size；新增 tasklist、sanitize-html 及必要类型。 |
| Host | 固定 .NET LTS SDK，System.Text.Json 和管道 API；Microsoft.Data.Sqlite 固定版本并提交 NuGet lock。 |
| UI | 原生 TypeScript/CSS，不引入前端服务器。 |
| 验证 | 保留 Node 测试和真实 VS Code 入口；增加 Host 和跨窗口场景。 |

global.json 必须写实际已验证的完整 SDK 版本，不能只写一个未核实示例号。新增 npm 依赖用 --save-exact，NuGet 使用锁文件还原；所有资产从本地发布目录加载。

### 25.2 Host 项目关键属性

下列为拟新增项目属性，SDK 和包的精确版本另由锁文件固定：

~~~xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>WinExe</OutputType>
    <TargetFramework>net10.0-windows</TargetFramework>
    <UseWindowsForms>true</UseWindowsForms>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
    <RestorePackagesWithLockFile>true</RestorePackagesWithLockFile>
    <SelfContained>true</SelfContained>
    <PublishSingleFile>false</PublishSingleFile>
    <PublishTrimmed>false</PublishTrimmed>
  </PropertyGroup>
</Project>
~~~

选择自包含目录发布，包含运行时与 SQLite 原生 DLL。一个 Host EXE 负责多个模式，不等于所有运行时和扩展资产必须压进一个物理文件；避免为了单文件外观引入额外解包和原生依赖加载问题。

### 25.3 构建命令

以下命令在对应模块实际完成后使用，当前仓库尚无 Host 工程，不应把它们写成当前已执行结果。

~~~powershell
Set-Location -LiteralPath D:/Codes/vscmd/prototype
npm ci
npm run build

Set-Location -LiteralPath D:/Codes/vscmd
dotnet restore ./host/VscMdr.Host.csproj --locked-mode
dotnet publish ./host/VscMdr.Host.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=false -p:PublishTrimmed=false -o ./dist/host/win-x64
~~~

首次生成 packages.lock.json 后再启用 --locked-mode。Arm64 等架构单独构建、打包和验证；不把 x64 结果外推。

scripts/build.ps1 汇总构建，scripts/package.ps1 生成带版本的离线目录，操作前核验输出路径在项目 dist 内；不删除源目录或用户会话目录。

### 25.4 扩展分发与资产清单

发行目录包含标准扩展目录及 VSIX 备份。扩展目录根部具有 package.json、dist 和 media 等必要文件，供 --extensions-dir 发现。C03 在目标 VS Code 验证真实扫描、扩展 ID 和激活结果；不能依赖开发路径掩盖扫描失败。

发布清单至少记录：

~~~json
{
  "product": "VscMdr",
  "releaseVersion": "0.2.0",
  "hostProtocolVersion": 1,
  "pageProtocolVersion": 2,
  "stateSchemaVersion": 1,
  "editorViewType": "vscmdr.reader",
  "extensionId": "local-vscmdr.vscmdr-prototype",
  "architecture": "win-x64",
  "renderFeatures": {
    "math": false,
    "mermaid": false,
    "tasklist": true
  }
}
~~~

实际清单另含每个产物的长度和 SHA-256、选定运行时版本、已验证 VS Code 版本和许可列表。构建时校验扩展、Worker、前端、CSS、SQLite 原生依赖齐全；不打入 node_modules、.audit、测试用临时程序或个人凭据。

### 25.5 手动升级和回退

1. 安装新版到新的 releases/version，不覆盖正在使用的旧运行时和扩展。
2. 提示用户关闭本产品阅读窗口；Host 排空并等待自身进程退出。
3. 备份状态库，迁移并记录成功版本；更新本产品快捷方式和打开方式。
4. 下次显式启动使用新版本，显示起始页，保留最近阅读和偏好。
5. 失败时恢复匹配的程序、扩展和数据库备份；不只回滚 EXE。
6. 不能终止用户普通 Code.exe、删除日常便携 data，或把旧会话自动打开当成恢复手段。

## 26. 自动检查、实机验收与证据

### 26.1 编码过程的检查层次

| 层次 | 检查重点 |
| --- | --- |
| 核心逻辑 | 路径、身份、解码、预算、token、引用、历史优先级、状态迁移。 |
| Host | 帧编解码、占用状态机、批次目标、请求幂等、SQLite 事务、退出和重登。 |
| 扩展宿主替身 | Provider 生命周期、候选面板、active/inactive、版本、断连和关闭。 |
| 页面 DOM | 大纲、查找映射、消息、焦点和位置状态；布局仍需真实浏览器。 |
| 真实 VS Code | 发行扩展扫描、页面 CSP、真实几何布局、切换、隐藏重建和输入。 |
| Windows 实机 | EXE、Shell 多选、关联、拖放、原生前台、路径、UNC、升级。 |

旧测试中“非 UTF-8 一律拒绝”“页面拖放只提示”“比例刷新位置”等断言需要按新行为分类更新。保留它们对应的只读、错误和版本保护目标，不能删掉旧用例后只剩简单成功测试。

### 26.2 R1 验收矩阵

| 编号 | 操作 | 通过条件 |
| --- | --- | --- |
| R01 | 双击 EXE，无文件参数 | 专用起始页；有打开、最近阅读和设置；无旧标签自动恢复。 |
| R02 | 在发行环境打开真实 Markdown | 不需要 Node/npm/SDK；直接只读正文；无源码过渡页。 |
| R03 | 中文、空格、井号、大写后缀及三种后缀 | 全链路路径正确，不产生替代文档。 |
| R04 | 窗内多选混合有效/失效/重复文件 | 固定默认目标、逐项结果、最终激活正确。 |
| R05 | 两个窗口同时打开同一文件 | 一个有效所有者；候选无正文副本。 |
| R06 | 同名不同目录、等价路径和硬链接 | 不同文件可分开，同一实际文件按已验证身份去重。 |
| R07 | 最小化窗口，再次外部打开 | 正确标签被定位；前台结果有真实确认或明确平台失败提示。 |
| R08 | 切标签、关闭、固定、恢复最近关闭 | 位置正确；关闭一窗不影响其他窗；固定不触发重启恢复。 |
| R09 | 普通 Markdown、任务列表、高亮和复制 | 内容完整，任务框只读，围栏/缩进代码复制缩进换行正确。 |
| R10 | 同级、子级、../ 图片及缺失图片 | 真实路径加载，局部错误不阻断正文；未开放父目录树。 |
| R11 | 大纲跳级、重复标题、长标题、折叠和过滤 | 树和正文对应，祖先保留，键盘和当前章节正确。 |
| R12 | 查找中文、代码、跨内联词和无结果 | 高亮与序号正确；不索引按钮/大纲；源码不打开。 |
| R13 | 切文档、当前文档刷新、旧快照查找 | 切换清空；刷新重算；失败绑定旧内容版本。 |
| R14 | 文内及跨文档后退、前进 | 恢复来源位置，不重复入栈；失败不移动 cursor。 |
| R15 | 跨窗口链接、后退和前进 | 复用原所有者，来源/目标历史交接正确，无循环。 |
| R16 | 关闭程序后手动打开和最近阅读 | 重启空页；记录保留；显式章节优先于旧位置。 |
| R17 | 插入前文、删当前章节、慢图片和调整字号 | 按锚点/上下文恢复；用户主动滚动后不被跳回。 |
| R18 | UTF-8/BOM、GBK、GB18030 四字节及坏字节 | 解码选择准确，覆盖可记忆，源字节不变。 |
| R19 | 外部普通保存、原子保存、连续改写 | 自动更新同一面板；旧版本任务失效；查找和大纲一致。 |
| R20 | 删除、权限错误、恢复源文件 | 旧快照清楚；原文不创建替代；恢复后重新同步。 |
| R21 | 多窗口修改设置并重启 | 合法值生效、无广播回写循环、偏好保留。 |
| R22 | 专用原生拖放窗口与目录混合输入 | 取得真实路径，合法整批打开；目录混合整批拒绝。 |
| R23 | 正文和工作台外框误拖 | 支持边界明确；正文阻止默认；误开工作区可恢复且不写入。 |
| R24 | 当前用户注册、Shell 单开和多选、卸载 | 进入阅读路由；数量边界说明；其他关联保留。 |
| R25 | 大文件、超长行、大量匹配和异常线程 | 有进度、取消、明确预算和实际终止；正常样本不能靠跳过通过。 |
| R26 | 真实长路径和挂载 UNC/断连 | 打开、身份、图片、监听和超时全链路有记录。 |
| R27 | 最后一窗关闭同时打开文件 | 新请求不丢，延迟退出可取消，排空后可重试选主。 |
| R28 | 服务异常退出、窗口重登和迟到确认 | 不重开历史集合、不制造副本、旧 epoch/lease 不生效。 |
| R29 | 数据库损坏、迁移失败和磁盘写入失败 | 错误明确，备份保留，可回退；源文件不受影响。 |
| R30 | 断网、开发窗口并存及完整阅读只读 | 本地阅读有效；源文档/资源哈希、目录和日常配置不变。 |
| R31 | 连续切换/重复打开关闭及隐藏页重建 | 无持续监听、线程、缓存引用和进程累积。 |
| R32 | 发布包重装、更新及回退 | 无开发路径依赖；本产品状态保留，已验证版本可运行。 |

R26 未具备实际共享或系统长路径条件时，标注未验证并列出缺少条件；不能用纯函数测试替代。面向本人实际使用环境的必需行为失败应修复，不能直接把失败登记为产品完成。

### 26.3 样本与只读基线

新增固定样本：中文同名目录、含井号路径、三类编码、重复/Setext/跳级标题、普通及缩进代码、任务列表、跨内联查找、宽表格、相对图片、失效链接、原子替换和各种预算输入。

每个只读用例保存源 Markdown、资源哈希和源目录清单；外部改写测试只改专用样本，并与只读比对分开。普通 VS Code 的配置和已有开发窗口状态也需保留检查依据。

### 26.4 性能与长期运行

初始测量集为 1 MiB 以内普通文档、含 100 个标题的长文和实际常用文档，另记录最大常用文件、窗口数和标签数。可先以冷启动正文 10 秒内、热打开 2 秒内、常规查找反馈 300 毫秒内为工程目标；这些数值未在本轮测得，C01 记录实机基线并在开发中定位超时。

每项至少 5 次，记录中位和最差值。进行 20 轮打开关闭和不少于 30 分钟持续阅读，检查专用进程数、内存趋势、工作线程、目录监听、缓存引用和数据库写入。

VS Code 自身有运行时开销，Worker 的堆限额不是整个应用内存上限。测量与正常样本结果一起决定预算，不能只用一次构建或短文档证明稳定。

### 26.5 证据格式

每次验收输出到 docs/verification/<版本与日期>/，包括：

- environment.json：Windows、版本类型、架构、VS Code 版本/提交/渠道、安装形态、Host 与扩展版本。
- results.json：用例编号、样本、操作、实际结果、耗时及通过/失败/未执行。
- readonly.json：哈希与目录基线比对，避免默认写入正文内容。
- screenshots/：必要的焦点、大纲、查找、异常及布局证据。
- limitations.md：实际边界、未验证环境和复现方法。

发布检查不得把文档中的计划、P0 旧记录、模拟宿主或保护提示当作新版本实机成功。

## 27. 当前用法与 R1 目标用法

### 27.1 当前仓库的 P0

目前仍按 [原型使用说明](../prototype/README.md)构建和运行。可用的现有方式是：

~~~powershell
Set-Location -LiteralPath D:/Codes/vscmd/prototype
npm ci
npm run build
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ./scripts/start.ps1 -CodePath 'C:/实际安装目录/Microsoft VS Code/Code.exe' -FilePath './README.md'
~~~

将 CodePath 替换为真实且不受便携 data 覆盖的程序位置。该命令是开发原型用法，不是已交付的独立 EXE。

### 27.2 R1 实施后的用法

~~~powershell
& 'D:/Apps/VscMdr/VscMdr.exe'
& 'D:/Apps/VscMdr/VscMdr.exe' --open 'D:/资料/说明.md'
& 'D:/Apps/VscMdr/VscMdr.exe' --register-user
~~~

先通过设置确认 VS Code 路径，再按 Windows 打开方式选择 VscMdr。此后的常规流程为双击文件、窗内选择、专用拖放、最近阅读或链接导航。

使用说明必须展示支持的专用拖放窗口、公式/图表本阶段的文字展示、编码选择、源文件失效时的旧快照、系统拒绝前台激活的处理，以及手动升级和状态恢复方法。

## 28. R1 完成定义

- [ ] 独立 EXE、专用窗口和发行扩展可在本人电脑启动，无开发工具依赖。
- [ ] 文件选择、命令参数、打开方式及专用拖放均直接打开真实文件。
- [ ] 批量、同名文件、并发、跨窗口去重和前台交接有实际结果。
- [ ] 基础 Markdown、任务列表、复制、安全 HTML 和本地相对图片可读。
- [ ] 大纲树、过滤、折叠、宽度、跟随、长标题和键盘操作完整。
- [ ] 当前文档查找、高亮、前后匹配、切换清空和刷新重算完整。
- [ ] 文内与跨文档后退前进、跨窗口返回及历史分支正确。
- [ ] 阅读位置、最近阅读、最近关闭和偏好持久，重启不自动打开文档。
- [ ] 编码选择只读，刷新、文件删除恢复和旧快照清晰。
- [ ] 隐藏页重建、布局恢复和用户主动滚动不会相互覆盖。
- [ ] 输入保护、网络 I/O 取消、线程终止及资源回收有证据。
- [ ] 只读、环境隔离、离线、正常样本和长期运行验收完成。
- [ ] 当前用户安装、关联、卸载、手动升级和回退说明齐全。
- [ ] 公式与图表未启用，并在本阶段说明中清楚记录，未被误列为验收失败。

本文给出的是 R1 完整实施规格。当前新能力的完成状态以实际代码、构建产物和上述验收记录为准。

本次文档自检：新方案与仓库首页的本地链接有效，28 个代码围栏闭合；11 段 TypeScript 接口合并后通过严格类型检查；9 张 SQLite 表及 schema 版本在内存数据库创建成功；项目 XML 和发布清单 JSON 可解析。这些结果仅证明文档示例与结构的自洽性，不代表 Host 或 R1 功能已经实现。



