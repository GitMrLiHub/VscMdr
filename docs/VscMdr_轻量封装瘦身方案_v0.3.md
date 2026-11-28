# VscMdr 轻量封装瘦身方案

版本：0.3  
日期：2026年11月28日  
状态：0.3.0 轻量封装已按本方案实施，实际结果见 [编码与验证报告](VscMdr_轻量封装编码与验证报告_v0.3.md)。  
范围确认：用户已选择“一个专用阅读窗口、多标签，移除跨窗口全局去重、后台协调服务和专用拖放窗口，优先轻量封装”。

最新调整：用户明确要求体积目标不设限。本方案中的体积只作基线和结果统计，不设置目标大小、发布硬上限或因大小触发构建失败的门槛；不捆绑多余运行环境的架构原则继续执行。

> 0.3.1: [便携版与自定义数据目录](VscMdr_便携数据目录兼容说明_v0.3.1.md)替代下文拒绝便携 data 的限制与 code-user-data 布局。

## 1. 改造目标与文档优先级

VscMdr 回到“为本机已安装的 VS Code 提供 Markdown 阅读入口和阅读交互”的定位。最终用户双击程序或 Markdown 文件，即可在专用窗口中阅读；自己的 VS Code 配置和扩展保持隔离。

本阶段只交付一个小型 Windows 原生启动器和一个阅读扩展。窗口、标签、文件打开路由、扩展运行环境、持久化存储均优先复用 VS Code。产品只补充只读正文、大纲、查找、导航和阅读偏好等必要能力。

本方案替代旧文档中与下列事项有关的下一阶段要求：C# Host、自包含 .NET 发布、多阅读窗口、跨窗口全局去重、专用拖放窗口、SQLite 状态库和跨窗口同步。未冲突的阅读、只读、资源处理及隔离要求继续保留。公式、Mermaid 继续暂缓。

旧版方案和报告仍描述 0.2.0 的实现与验证事实，不将旧验证结果标记为本次改造已通过。当前可运行版本的操作仍见 [使用说明](../USAGE.md)。

## 2. 体积基线与问题来源

以下为本目录 0.2.0 发布产物实测，采用文件长度之和，1 MiB = 1,048,576 字节，不是文件系统“占用空间”。

| 组成 | 解压体积 | 占比 | 处理 |
| --- | ---: | ---: | --- |
| .NET、WinForms 和框架语言资源 | 117.09 MiB | 96.37% | 完整移出新发行包。 |
| 阅读扩展和页面资产 | 1.71 MiB | 1.41% | 保留阅读部分，删除 Host 接入与失效入口。 |
| SQLite 原生库及托管依赖 | 2.14 MiB | 1.76% | 删除产品自带的这一组依赖。 |
| 原 Host 程序、配置和调试符号 | 0.35 MiB | 0.29% | 替换为短命原生启动器。 |
| 说明、许可及清单 | 0.21 MiB | 0.17% | 按实际依赖重新生成。 |
| 合计 | **121.50 MiB** | **100%** | ZIP 当前为 **49.28 MiB**。 |

膨胀原因是旧 [打包脚本](../scripts/package.ps1) 采用 `--self-contained true` 和 `PublishTrimmed=false`，旧 [Host 项目](history/VscMdr-0.2-retired-source.zip) 又启用 WinForms。仅用于启动提示、选择 Code.exe 和拖放的小界面带入了整套运行环境。

开发工作目录另有约 1.94 GiB 的 `.tools`、约 1.04 GiB 的 `prototype/.audit`、171 MiB 的 `host/bin`。它们主要是 SDK、验证环境和编译输出，未进入当前发行包；这些占用应按第 13 节单独治理。

## 3. 明确保留、删除和收缩的范围

### 3.1 必须保留的用户能力

| 能力 | 轻量版要求 |
| --- | --- |
| 独立入口 | 双击 `VscMdr.exe`，可直接进入阅读界面；无需终端、npm 或扩展开发模式。 |
| 文件打开 | 支持 `.md`、`.markdown`、`.mkd`，不区分后缀大小写；中文、空格路径；窗内多选。 |
| 系统打开方式 | 可选登记当前用户的打开方式和快捷方式；不强制修改 Windows 默认应用。 |
| 一个窗口、多标签 | 新文件进入同一个专用阅读窗口；标签切换、关闭和固定复用 VS Code。 |
| 同窗去重 | 相同规范路径在本窗口复用已有标签；不同目录同名文件分别显示。 |
| 正文 | Markdown、表格、只读任务列表、代码高亮与复制、安全 HTML、本地栅格图片。 |
| 大纲 | 层级、展开折叠、过滤、章节跳转、滚动跟随、宽度和长标题显示设置。 |
| 查找 | 当前可见正文的关键词查找、高亮、计数、上一处和下一处。 |
| 导航 | 文内及跨 Markdown 文档跳转，窗口内后退与前进，网站交系统浏览器。 |
| 阅读延续 | 位置记忆、最近阅读、最近关闭；重新启动不自动恢复旧标签集合。 |
| 阅读设置 | 主题、字体、字号、行高、正文宽度和大纲设置；关闭后保留。 |
| 刷新与异常 | 外部修改后刷新；当前可见文档读取失败时保留旧快照并告警；可重试。 |
| 编码 | UTF-8/BOM；保留现有 GBK、GB18030 只读重试。 |
| 只读与隔离 | 不写源 Markdown、图片、源目录，不修改日常 VS Code 配置。 |

### 3.2 从本阶段删除的能力和基础设施

| 删除项 | 删除后的行为或替代方式 |
| --- | --- |
| C# Host、.NET 和 WinForms | 原生启动器只处理启动和系统入口；常规界面在 VS Code 中完成。 |
| Broker、命名管道和协议 | 使用 VS Code 自身的实例路由，不新增 TS Broker、HTTP、WebSocket 或请求投递队列。 |
| 多阅读窗口产品入口 | 移除“新窗口”和 `--new-window` 产品参数。使用一个窗口中的多个标签。 |
| 跨窗口全局去重 | 移除占用表、租约、心跳、选主、重登、窗口登记和跨窗口激活。 |
| SQLite 产品状态库 | 使用扩展的 `globalState` 保存少量阅读状态。 |
| 原生专用拖放窗口 | 移除“拖放打开”按钮。支持拖文件到 EXE；窗内使用“打开文件”。 |
| 跨窗口偏好广播 | 当前窗口立即应用，VS Code 负责保存。 |
| 全局资源缓存服务 | 本地图片按有界读取转换为内存数据，不保存持续增长的图片磁盘副本。 |
| 每窗口新建 user-data-dir | 改为一个固定产品目录，避免反复生成新的运行环境。 |
| 硬链接身份合并 | 以规范路径去重；不同路径的硬链接不再要求识别为一个标签。 |
| UNC 专用 I/O 子进程 | 本阶段只支持本地磁盘文件；UNC 在入口拒绝，映射网络盘退出保证范围。 |
| 外部命令行章节参数 | `--fragment` 退出轻量版范围；文档内章节链接和大纲跳转继续保留。 |
| 独立更新器、安装器和后台托盘 | 手动解压更新，提供可选的当前用户打开方式登记。 |
| 文档库、文件夹扫描和全文索引 | 不提供相关入口。 |

目录、工作区文件、混合文件夹输入不交给 VS Code。网页内部拖放先阻止默认行为，再提示使用“打开文件”；不把浏览器 `File` 内容复制成临时 Markdown。

VS Code 工作台仍可能通过原生菜单被用户主动开出额外窗口。轻量版不承诺全局禁止此行为，也不为此重建窗口管理系统。受支持流程始终使用一个阅读窗口。

### 3.3 继续不纳入的内容

公式和 Mermaid 图形渲染、自定义主题制作、编辑保存、收藏标签、云同步、文档库搜索、PDF 内嵌阅读和同窗分栏均不进入本次改造。

## 4. 最终架构

```text
资源管理器 / 桌面入口 / 拖文件到 EXE
                    |
                    v
          VscMdr.exe（原生短命启动器）
          探测 Code.exe、检查文件、启动
                    |
                    v
       已安装 VS Code：固定专用 user-data-dir
       自带实例路由、窗口、标签、扩展宿主
                    |
                    v
          VscMdr 阅读扩展（TypeScript）
       只读 Provider + 阅读页面 + 少量状态
                    |
                    v
      本地 Markdown / 合法本地图片 / 系统浏览器
```

图中的箭头表示启动和调用关系。启动器退出后，阅读扩展独立随 VS Code 工作；无自有后台服务，也无需向启动器维持连接。

继续采用 `CustomReadonlyEditorProvider` 和已有 `markdown-it` 渲染链。该部分现在体积很小，并直接支撑文件 URI、消息、查找和链接控制；不重新迁回存在公开 API 断层的原生 Preview 面板。

不单独分发 Node.js、Electron、VS Code、.NET、WebView2 或浏览器运行环境。TypeScript 代码使用 VS Code 扩展宿主提供的 Node 环境。

## 5. 小型原生启动器

### 5.1 技术和职责

选用 C++ 与 Win32 API，构建 Windows x64 GUI 程序，使用 MSVC `/MT` 静态链接必要的 C/C++ 运行库代码。不使用 MFC、ATL、Qt、WinForms、WebView2 或第三方 GUI 库；最终机器无需另装 VC++ Redistributable。

仅保留下列职责：

1. 解析 UTF-16 参数，识别支持的文件后缀，拒绝目录和不支持类型。
2. 发现或让用户选择现有 `Code.exe`；保存路径。
3. 首次准备固定产品配置与扩展目录。
4. 调用 VS Code 打开有效文件，随后退出。
5. 按显式命令登记、移除当前用户的打开方式和快捷方式。

错误提示使用 `MessageBoxW`；必要的 Code.exe 选择使用 Windows 文件对话框。快捷方式使用系统 `IShellLinkW`，注册信息使用 HKCU。均不引入额外运行时。

### 5.2 参数范围

```text
VscMdr.exe
VscMdr.exe --open <file1> [file2 ...]
VscMdr.exe <file1> [file2 ...]
VscMdr.exe --code <Code.exe>
VscMdr.exe --register-user
VscMdr.exe --unregister-user
```

无文件时：没有阅读窗口则进入起始页；已有阅读窗口则激活它，并保留当前阅读内容。`--code` 单独执行时仅保存路径。

批量输入最多 100 个文件，并受 Windows 实际命令行长度约束；超过长度时要求在窗内多选，不静默截断路径。输入有无效项时汇总说明；其余有效文件仍打开。不同入口并发到达时沿用 VS Code 接收顺序，不再承诺自有批次事务或跨进程精确排序。

启动器退出码只能表明参数检查与启动提交的结果，不能视为正文已经渲染成功；后续读取、渲染错误由扩展在页面中报告。移除旧版等待服务“渲染确认”后返回的机制。

### 5.3 启动方式

最终逻辑使用以下参数；示意路径须替换为实际绝对路径：

```text
Code.exe
  --user-data-dir <LOCALAPPDATA>/VscMdr/slim/code-user-data
  --extensions-dir <LOCALAPPDATA>/VscMdr/slim/extensions
  --reuse-window
  <经过检查的绝对文件路径...>
```

通过 `CreateProcessW` 指定完整可执行文件路径，并按 Windows 参数规则处理引号与反斜杠，不拼接 `cmd /c` 或 PowerShell 命令。文件路径统一为绝对路径，不把文件内容作为参数，也不把 URI 命令当作文件输入。

对子进程建立独立环境块，移除继承的 `ELECTRON_RUN_AS_NODE`、`VSCODE_*` 及旧 `VSCMDR_SESSION_MANIFEST` 等变量；不修改父进程或系统环境变量。不再通过“每次启动的环境变量”传递待打开文件，避免 VS Code 实例复用时丢失请求。

固定产品目录用于与日常 VS Code 区分。`--reuse-window` 复用该产品实例的最近活动窗口；产品自身不提供第二个窗口入口。此路由和冷启动时自定义编辑器的解析顺序必须先通过 S01 实机验证，不能仅凭参数名称推定成功。

### 5.4 Code.exe 选择

依次使用已保存路径、Stable User 安装、Stable System 安装、注册信息和可确认的 PATH 程序位置。自动发现失败再显示选择对话框。继续拒绝相邻有便携 `data` 目录的安装，因为它可能覆盖隔离参数。

首轮仍以已验证的 VS Code 1.148.0 为兼容基线，不凭本方案降低最低版本。UNC、设备路径和对应的文件 URI 在启动器、扩展及资源解析入口拒绝；规范路径解析后再次检查，避免通过链接转入 UNC。

启动器可通过 `GetDriveTypeW` 拒绝系统明确报告的映射网络盘。扩展内不为盘符分类引入原生 Node 插件或另建探测服务；窗内选择到的特殊挂载和未识别网络盘不进入支持范围，不承诺可靠的读取超时或强制取消。此限制必须写入使用说明，不能把 Node 异步读取误称为有界的网络 I/O 隔离。

## 6. 固定产品目录和扩展分发

```text
%LOCALAPPDATA%/VscMdr/slim/
  code-user-data/                固定的 VS Code 专用用户数据
    User/settings.json           产品工作台默认配置
    User/globalStorage/          VS Code 管理的扩展状态
  extensions/                    只安装 VscMdr 阅读扩展
```

发行包中保留一份标准扩展目录。首次使用时复制到上述可写的 `extensions`，避免要求发行目录可写；同版本不重复复制。新版本在所有产品窗口关闭后更新扩展，再启动 VS Code。复制使用临时目录，完成后再替换目标；不在运行期间覆盖已加载文件。

扩展内部 ID 暂时沿用 `local-vscmdr.vscmdr-prototype`，编辑器 viewType 沿用 `vscmdr.reader`，减少无关迁移。对外仍显示 VscMdr，版本升级到 0.3.0。包中的版本目录、`package.json` 和启动器版本由同一构建版本生成。

标准目录能否被目标 VS Code 正确发现是 S01 的交付门槛。若扫描机制需要调整，采用官方离线 VSIX 安装流程并完成真实验证；最终发行包只保留所选分发形式，不同时携带扩展目录和同内容 VSIX。不得采用扩展开发模式作为用户入口。

默认设置首次创建，后续只迁移产品拥有的工作台项，阅读偏好单独保存在扩展状态中。至少固定以下行为：

| 设置或策略 | 取值或行为 |
| --- | --- |
| `files.autoSave`、`files.hotExit` | `off` |
| `window.restoreWindows` | `none` |
| `workbench.startupEditor` | `none`，起始页由扩展判断是否需要。 |
| `workbench.editor.enablePreview` | `false` |
| `workbench.editor.enablePreviewFromQuickOpen` | `false` |
| `workbench.editorAssociations` | 三种 Markdown 后缀指向 `vscmdr.reader`。 |
| `files.readonlyInclude` | 包含上述 Markdown 后缀。 |
| `telemetry.telemetryLevel` | `off` |
| `update.mode` | `none` |
| `extensions.autoUpdate` | 目标版本使用 `off`；其他版本按实际 schema 验证。 |
| `extensions.autoCheckUpdates` | `false` |
| 推荐、实验、AI 和自然语言设置搜索 | 关闭目标版本中对应的后台联网入口。 |
| 常规界面 | 隐藏活动栏和底部面板；阅读状态在页面内显示。 |

不启用 Settings Sync，不为阅读状态调用 `setKeysForSync`。关闭产品更新入口不能证明 VS Code 全进程完全无网络；离线阅读通过实机断网场景确认。

专用环境识别使用固定产品目录与 `context.globalStorageUri` 的归属检查，不采用每次启动生成的会话清单。只有确认处于产品 profile 时才设置 `vscmdr.session` 快捷键上下文、应用产品工作台策略或显示自动起始页。扩展若被用户手动装入日常 VS Code，不自动改写其设置。

## 7. 阅读扩展收敛

### 7.1 启动和文件路由

`bootstrap.ts` 直接注册只读 Provider 和阅读命令，不再查找 Host 清单、连接服务或等待租约。

外部文件由 VS Code 原生 CLI 进入自定义编辑器。窗内选择、最近阅读、正文链接统一调用扩展自己的 `openLocal`，以同一份正在打开的 Promise 和规范路径表去重。

起始页只在没有正在打开的目标和阅读标签时显示。以标签事件和 Provider 生命周期协调，不靠固定延迟猜测文件是否打开；冷启动带文件时不能让起始页抢走正文焦点。最后一篇关闭后可显示起始页。

Provider 继续使用 `supportsMultipleEditorsPerDocument: false` 和 `retainContextWhenHidden: false`。冷启动、热启动和资源管理器打开必须直接显示只读正文，避免先显示源码再切换造成闪烁或误操作。

### 7.2 状态存储

将现有 `LocalReadingState` 改为使用 `ExtensionContext.globalState` 的 `ReadingState`。只保留版本、偏好、最近阅读、最近关闭、按规范路径记录的位置和编码。

- 最近阅读最多 100 条，最近关闭最多 20 条，位置和编码合计最多 500 篇。
- 数据采用有界、经过验证的结构；逻辑序列化上限 2 MiB，达到限额时先清理最久未使用的位置记录。
- 同一个扩展实例通过一个写队列保存；滚动写入防抖，标签失焦或关闭时主动提交。
- 页面状态先验证再持久化；字段损坏时提示，不用未经验证的路径或 CSS 设置覆盖有效数据。
- 不依赖 `deactivate` 是必然执行的；异常终止后允许损失最后一个防抖周期的位置。
- 版本不兼容时保留原值并报告，不直接清空整份历史。

VS Code 可以在内部使用数据库实现状态存储；VscMdr 不直接操作其数据库，也不随包携带 SQLite 驱动。

旧 `%LOCALAPPDATA%/VscMdr/state/reader.db` 保持原样。轻量版采用新的存储空间，不自动读取或转换旧 SQLite，不为一次迁移继续分发数据库运行库。首次启动使用默认阅读偏好；旧阅读记录仍可在旧版使用。若以后确有迁移需求，单独提供一次性的中性 JSON 导入，不阻断轻量版交付。

### 7.3 阅读页面和交互

保留现有大纲、查找、布局恢复、正文分片、代码复制、偏好页、底部状态、最近阅读和导航模块。保留专用 Webview 是实现这些交互所需的小型界面层。

删除“新窗口”“拖放打开”“协调连接断开”“重试 Host”“渲染许可等待”等 UI 和消息类型。Windows 打开方式登记放在启动器命令和使用说明中，正文工具栏不承担系统配置操作。

后退和前进采用窗口内有界历史，最多 100 项，回放不递归新增历史。各标签分别保存位置，切换时只更新当前大纲和查找状态。

### 7.4 图片和资源

复用 `loadLocalImage` 已有的数据 URI 路径，移除 Host 资源缓存预留、提交和磁盘清理协议。只读取文档实际引用且通过类型、大小、像素和帧数检查的本地图片；合法 `../` 仍以真实文档位置为基准解析。

图片逐张传递给页面，不把所有 Base64 与正文重复放进单个巨大消息。Base64 比原始字节约增加三分之一体积，应计入内存评估。读取结束后不保留无用的原始 Buffer，取消或旧版本结果及时释放。

`localResourceRoots` 只授权产品前端资产，不把磁盘根目录加入授权。保留严格 CSP、HTML 清洗、脚本 nonce 和页面消息验证；图片 MIME 来自真实文件头。远程图片、SVG、脚本、iframe、命令链接继续禁止自动加载。

### 7.5 大文件、刷新和资源释放

保留当前文件、单行、标题、HTML、图片像素和解析超时限制，不为降低发行体积删除防卡死保护。全局渲染许可服务改为扩展内一个简单队列：同一时刻一个读取与渲染任务，排队只存路径和任务元数据，避免先把所有文件解码后再等待。

仍在 VS Code 的 Node 环境中使用可终止 Worker；不另带 Node 程序。不新增常驻线程池。批量任务允许取消，旧刷新结果不能覆盖新结果。

仅保留当前文档和最近一篇隐藏文档的完整渲染快照，其余标签保留路径、位置和少量元数据，激活时重新读取。旧快照承诺针对仍保有正文的文档；已释放的隐藏文档如果被删除，重新激活时显示读取错误。此边界写入使用说明。

监听只针对已打开文档和已确认的引用；关闭标签释放 watcher、定时器、Worker 和图片数据。自动刷新、查找重算和章节位置恢复继续复用现有逻辑。

## 8. 逐文件改造与删除清单

下表记录改造清单。0.3.0 已删除旧正式源码并保留小型历史归档；旧 SDK 和编译目录的清理受自动审批限制，实际状态见实现报告。无需同时维护两套正式产品。

| 现有文件或目录 | 动作 |
| --- | --- |
| `host/` 全部源码和 NuGet 锁文件 | 原生启动器通过验收后，从主实现删除。历史由 Git 保留。 |
| `global.json` | 删除，项目不再依赖 .NET SDK。 |
| `prototype/src/host-client.ts` | 删除，包含 HostManifest、Grant、帧协议及重连。 |
| `prototype/src/bootstrap.ts` | 删除 Host 分支和 P0 环境变量入口，保留一个生产启动流程。 |
| `prototype/src/reader-provider.ts` | 删除 grants、host 调用、cacheReserve/cacheCommit、跨窗口路由和原生拖放；直接使用同窗状态与导航。 |
| `prototype/src/files.ts` | 删除 `setIoExecutable`、remoteRead、remoteMetadata 和 Host 子进程；补充本地路径范围校验。 |
| `prototype/src/reading-state.ts` | 更名或重构为 `ReadingState`，接入 `globalState` 并限制记录数量。 |
| `prototype/src/ui/shell.ts`、`ui/main.ts`、`protocol.ts` | 同步移除已删除按钮、服务状态和消息，不能只隐藏 UI 而留下处理器。 |
| `prototype/src/rendering/`、`prototype/src/ui/outline.ts`、`prototype/src/ui/find.ts`、`prototype/src/ui/layout.ts` | 保留并做必要接口调整。 |
| `prototype/src/worker-client.ts` | 保留超时和终止，加入单窗口串行任务调度。 |
| `prototype/package.json` | 删除新窗口和拖放命令、快捷键；版本更新为 0.3.0，保留编辑器 ID。 |
| `prototype/scripts/build.mjs` | 区分开发和发布，发布启用压缩，不带 sourcemap 和测试用 `core.cjs`。 |
| `prototype/scripts/start.ps1` | 收敛为开发便利入口，使用产品相同的启动逻辑；不再创建随机长期配置目录。 |
| `scripts/package.ps1` | 改为原生 EXE + 扩展白名单打包，不再调用 dotnet。 |
| `scripts/notices.mjs` | 仅收集实际分发的依赖；删除 NuGet、.NET 资产读取逻辑。 |
| `tests/host.cjs` | 在 Host 删除时移除，旧服务协议不再作为产品验收项。 |
| `tests/standalone.cjs` | 改为轻量发行包检查；删除租约、服务崩溃、跨窗口和 SQLite 相关场景。 |
| 源码附录同步脚本 | 调整为历史文档不再复制全量当前源码，防止删除文件后同步任务失效；新方案只链接实际源码。 |
| `README.md`、`USAGE.md` 和旧文档开头 | 交付时同步实际范围、启动路径、数据位置与兼容边界。 |

建议新增的源码范围：

```text
launcher/
  main.cpp                  参数、运行顺序与错误处理
  code.cpp                  VS Code 发现、参数转义与启动
  profile.cpp               固定配置、扩展部署和路径检查
  shell.cpp                 当前用户打开方式和快捷方式
  app.manifest              Windows 与长路径声明
  version.h                 构建生成的产品版本
scripts/
  build-launcher.ps1         使用已安装的 MSVC 工具链
  check-package.mjs          白名单、依赖和体积检查
```

模块可以按实际规模合并，不为每个逻辑再引入一个工程或库。`prototype` 目录本轮不必为了改名搬迁；先删基础设施，减少无关文件移动。

## 9. 依赖和构建边界

| 类别 | 保留 | 删除或禁止新增 |
| --- | --- | --- |
| 运行前提 | 本机已有的合适 VS Code，Windows x64。 | .NET Desktop Runtime、独立 Node 安装。 |
| Markdown | `markdown-it`、任务列表插件、现有 `highlight.js/lib/common`。 | KaTeX、Mermaid、完整语言包和插件市场管理。 |
| 文档保护 | `sanitize-html`、`image-size`、已有 `iconv-lite`。 | 为节省少量 KB 删除清洗或编码恢复。 |
| 前端 | 原生 TypeScript/CSS。 | React、Electron 壳、前端服务器和通用组件框架。 |
| 状态 | VS Code `globalState`。 | 产品自带 SQLite、ORM、跨进程共享状态协议。 |
| 构建 | 开发机 Node/npm、TypeScript、esbuild、MSVC 和 Windows SDK。 | 在仓库内默认下载整套 .NET SDK 或编译工具链。 |

发布配置的 `extension.cjs`、`render-worker.cjs`、页面 JS 均使用压缩和适当的 tree shaking。保留许可证要求的声明；调试映射保存在开发产物，不随用户包发放。先移除运行库，再衡量压缩收益，不为几百 KB 改写成熟解析器。

## 10. 发行目录与体积统计

```text
VscMdr/
  VscMdr.exe
  extensions/
    local-vscmdr.vscmdr-prototype-0.3.0/
      package.json
      dist/
        extension.cjs
        render-worker.cjs
        webview/
          main.js
          reader.css
          code-light.css
          code-dark.css
  defaults/settings.json
  USAGE.md
  THIRD-PARTY-NOTICES.txt
  release.json
```

这是目标布局。若 S01 验证后采用 VSIX，则用单个 VSIX 替换 `extensions`，不重复交付两种形式。

EXE、完整解压目录与 ZIP 均不设大小限制，发布时记录实际文件数、文件长度、总长度和压缩后长度。`release.json` 明确记录 `sizeLimit: null`。

产品仍不自带后台服务和平台运行环境。VS Code 用户目录固定为一个，不按启动或文档创建新目录。

打包采用白名单并检查 EXE 导入依赖，仅允许系统提供的 DLL；不能把 `VCRUNTIME*.dll`、`MSVCP*.dll` 等额外运行库安装要求藏到包外。失败条件是缺失文件、哈希不符、额外依赖或混入开发产物，不是体积数值。

禁止带入 .NET、SQLite、独立 Node/Electron、`node_modules`、SDK、`.tools`、`.audit`、`bin/obj`、测试报告、截图、sourcemap、PDB、日志和重复 VSIX。许可证不能随优化删除。

## 11. 性能和运行占用如何验收

发行包体积、产品生成的数据、VS Code 安装和进程内存分别统计。发行统计不包含用户本机的既有 VS Code；使用时仍须承担 VS Code 的进程和内存开销，不宣称能达到极小原生阅读器的内存水平。

至少记录冷启动到正文可见、热打开、十篇常用文档、切换查找、大图文档以及关闭后的占用。数据包含测试文档规模、VS Code 版本、各进程 PID 和峰值，避免只看启动器 EXE 的大小。

启动器完成提交后退出；无需启动器监测 VS Code 整个生命周期。最后关闭阅读窗口后应没有 VscMdr 自有服务；VS Code 自身短暂退出过程单独记录。反复启动 20 次不新增 20 个产品 profile。

## 12. 按顺序编码的任务

| 步骤 | 任务 | 交付条件 |
| --- | --- | --- |
| S00 | 记录当前包的体积、源码状态和必要基线；保留一个可回退的旧发行包。 | 不使用复制整个 `.tools` 的方式备份。 |
| S01 | 先验证固定 profile、标准扩展发现、`--reuse-window` 和默认只读编辑器路由；开发脚本可先作试验。 | 实际 VS Code 冷、热启动均直接显示真实 Markdown；普通开发窗口不接收文件。 |
| S02 | 实现最小 C++ 启动器与本地路径检查。 | 双击、无参数、中文空格文件、多文件均可提交；启动器随后退出。 |
| S03 | 将扩展转为单窗生产模式，移除 Host 协议，改用 `globalState`。 | 多标签、同窗去重、位置、最近阅读和偏好闭环。 |
| S04 | 删除失效交互、缓存服务和远程辅助链路，保留阅读回归。 | 无服务错误 UI；大纲、查找、链接、历史、复制、刷新可用。 |
| S05 | 完成打开方式、可写扩展目录部署与模板迁移。 | 新机器只需已安装 VS Code；日常环境不受改写。 |
| S06 | 删除 C# 工程和 .NET/NuGet 构建要求；重写发布、许可与体积统计。 | 新包无上述运行库，无开发模式依赖，实际大小如实记录。 |
| S07 | 执行轻量版实机验收，更新使用说明和结果。 | 附真实包大小、依赖、功能和边界记录；不沿用旧版通过数量。 |
| S08 | 清理旧构建、已结束验证环境和不再使用的 SDK。 | 源码、当前包、必要证据及用户阅读状态保留。 |

S01 是先决门槛。如果标准 VS Code 路由无法达成当前单窗打开行为，应先修正配置或选择官方支持的扩展安装方式；不直接退回自有 Broker 或再下载运行环境。

每一步改造只保留一份生产逻辑。旧 Host 可以在替代链路验证期间暂留，但 S06 完成后不再以“兼容分支”进入正式构建。

## 13. 工作目录和运行数据清理

### 13.1 开发产物

| 对象 | 规则 |
| --- | --- |
| `.tools/dotnet`、`dotnet-sdk.zip` | .NET 工程删除、替代构建验证通过后移除。 |
| `.tools/standalone-*`、其他明确的测试 profile | 仅删除本项目生成、已结束且没有活动进程占用的目录；报告先转存必要文本。 |
| `prototype/.audit` | 新验证改用系统临时目录；成功默认清理，失败最多保留最近 2 份。 |
| `host/bin`、`host/obj` | 删除旧 Host 时一并清理。 |
| 旧 `dist` | 保留当前轻量版与最多一个旧版回退 ZIP，避免同时堆积多套解压包。 |
| `prototype/node_modules` | 开发机可保留以便增量构建；不进入发行包和备份源码包。 |
| docs 验证证据 | 保留必要结论、小型 JSON 和代表性图片；避免复制完整测试 profile。 |

删除前先列出解析后的绝对路径、大小和归属，检查目标位于项目明确的生成目录内；拒绝符号链接或重解析点指向的外部位置。Windows 文件操作使用 PowerShell 原生命令，不拼接其他 shell 删除命令，不强杀用户的日常 VS Code。

补充 `.gitignore` 对 `.audit`、开发 `dist` 和测试临时目录的规则。测试结束必须在 `finally` 中释放自己创建的进程与临时 profile；失败日志应有数量和体积上限。

### 13.2 用户数据

旧版 `state/reader.db`、备份、用户资料和日常 VS Code 数据不进入开发清理范围。旧版 `sessions` 和 `cache` 在产品全部退出后才可按旧规则或单独清理操作处理，不能通过删除 `%LOCALAPPDATA%/VscMdr` 整个目录完成瘦身。

轻量版使用固定 profile，VS Code 自身缓存可能随使用增长，运行数据不设体积硬上限。产品不增加图片磁盘缓存、不生成每次启动目录；如需清理 VS Code 缓存，在产品关闭后仅针对已确认可再生的缓存，保留 `User` 状态。

## 14. 验收清单

### 14.1 必须通过

1. 在没有额外 .NET/Node 运行时依赖的环境中，借助既有 VS Code 打开真实 Markdown；不能使用开发者工具链掩盖缺失依赖。
2. 冷启动带文件、热启动带文件、无参数启动、资源管理器打开和窗内多选均符合单窗规则。
3. 连续打开同一规范路径只保留一个标签；不同目录同名文件均可见；普通 VS Code 窗口不接收产品请求。
4. 后缀大小写、中文、空格、只读文件和父目录只读场景正常；不改写任何源文件或资源。
5. 文件夹、工作区和 UNC 明确拒绝；启动器可识别的网络盘拒绝，其余特殊挂载按第 5.4 节记录边界，不悄悄复制、扫描或转入源码编辑器。
6. 大纲、过滤、章节跟随、自有查找、代码复制、返回前进和跨文档链接均可用。
7. 合法 `../` 本地图片可显示；缺图保留正文；不使用放宽 CSP 或授权整盘来解决资源问题。
8. 阅读位置、偏好、最近阅读和最近关闭在产品重启后保留；旧标签集合不自动恢复。
9. UTF-8/BOM 和 GBK 重试、外部原子保存、当前正文旧快照、取消大文件和解析超时仍正常。
10. 批量打开不创建无界 Worker；隐藏、关闭标签后释放不必要的正文和图片数据。
11. 如实记录解压大小和 ZIP，导入依赖、哈希和文件白名单检查通过，产物不包含 SDK 或平台运行环境；大小本身不构成失败条件。
12. 20 次打开关闭后仍使用固定 profile，没有 VscMdr 自有后台服务，没有持续增加的测试目录。

### 14.2 明确退出验收的旧项目

多窗口全局去重、跨窗口导航上下文、硬链接别名归属、Broker 崩溃重连、租约恢复、SQLite 事务和备份、原生专用拖放、UNC 辅助进程和 `--fragment` 不再执行为轻量版必需项。删除这些测试必须与相应代码和需求的删除一起完成。

已有 0.2.0 的测试只作为阅读能力回归参考。新方案必须记录重新执行的项目与真实结果，尤其不能将“构建通过”写成“单窗路由、只读和体积均通过”。

## 15. 本阶段交付物

- 原生启动器源码、可复现构建脚本和 Windows x64 EXE。
- 只保留阅读能力的专用扩展及离线前端资产。
- 一个可直接使用的 ZIP、实际大小统计、逐文件长度与哈希清单、实际依赖许可。
- 单窗使用说明、旧数据边界、手动升级和打开方式登记方法。
- 改造后真实体积、功能结果、进程退出与反复启动的数据记录。
- 已移除 Host/.NET/SQLite/IPC 依赖的源码结构及生成目录清理结果。

当前代码、实际大小和真实验证结果已在轻量封装编码与验证报告中记录。生成目录清理的未完成项单独列明，不计作已删除。

## 16. 公开接口依据

以下资料用于确认可复用能力和发布边界，不替代目标 VS Code 的实机验证。

- [VS Code CLI](https://code.visualstudio.com/docs/configure/command-line)：文件参数、复用窗口、独立用户数据与扩展目录，以及便携数据覆盖。
- [Custom Editor API](https://code.visualstudio.com/api/extension-guides/custom-editors)：自有只读编辑器承载。
- [ExtensionContext.globalState](https://code.visualstudio.com/api/references/vscode-api#ExtensionContext)：跨工作区的小型状态存储；产品不需要自行分发数据库驱动。
- [Webview API 与 CSP](https://code.visualstudio.com/api/extension-guides/webview#content-security-policy)：消息、资源授权和安全策略。
- [MSVC /MT](https://learn.microsoft.com/en-us/cpp/build/reference/md-mt-ld-use-run-time-library?view=msvc-170)：静态链接必要运行库代码；最终依赖仍以生成 EXE 检查结果为准。
- [Win32 创建进程](https://learn.microsoft.com/en-us/windows/win32/procthread/creating-processes)：原生启动流程。

