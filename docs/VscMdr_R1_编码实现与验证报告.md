# VscMdr R1 编码实现与验证报告

> 当前实现以 [VscMdr 0.3.0 编码与验证报告](VscMdr_轻量封装编码与验证报告_v0.3.md) 为准。本文保留历史需求或实现记录；已退出工程的源码链接转向 0.2.0 归档，旧源码附录停止同步。


版本：0.2.0  
日期：2026-11-28  
范围：独立打开本地 Markdown、只读展示与阅读交互；数学公式和图表渲染暂不启用。

## 1. 交付内容

已实现可运行的 `VscMdr.exe`、随包专用 VS Code 扩展、离线页面资源、命名管道协调服务、SQLite 状态存储和发布脚本。打开文件后直接进入只读阅读页面，不要求打开文件夹。

本机发行目录为 `dist/VscMdr/`，入口为 `dist/VscMdr/VscMdr.exe`；压缩包为 `dist/VscMdr-0.2.0-win-x64.zip`。构建产物被 Git 忽略，必须通过构建脚本重新生成或完整解压发行包。不要只复制 EXE。

操作说明见 [USAGE.md](../USAGE.md)。设计基线见 [独立打开与阅读交互编码实现方案](VscMdr_独立打开与阅读交互编码实现方案_v0.2.md)。旧 P0 方案、检查报告和验证目录保留为历史记录。

## 2. 实际架构与源码

| 模块 | 源码 | 职责 |
| --- | --- | --- |
| 原生入口 | [Program.cs](history/VscMdr-0.2-retired-source.zip) | GUI 启动、文件参数、批量取消、文件选择、原生拖放、辅助 I/O 和自检 |
| 平台能力 | [Platform.cs](history/VscMdr-0.2-retired-source.zip) | 稳定版 VS Code 探测与显式路径、隔离启动、文件身份、当前用户关联和快捷方式、窗口激活 |
| 协调服务 | [ReaderService.cs](history/VscMdr-0.2-retired-source.zip) | 选主、窗口登记、租约、全局复用、导航历史、批次去重、渲染许可和恢复 |
| 通信 | [Ipc.cs](history/VscMdr-0.2-retired-source.zip)、[host-client.ts](history/VscMdr-0.2-retired-source.zip) | 当前用户命名管道、长度帧、请求关联、超时、会话校验、重连与窗口重登 |
| 数据 | [StateStore.cs](history/VscMdr-0.2-retired-source.zip) | SQLite schema 1、WAL、位置、偏好、最近阅读/关闭、持久批次结果、备份 |
| 清理 | [ResourceCache.cs](history/VscMdr-0.2-retired-source.zip)、[SessionCleanup.cs](history/VscMdr-0.2-retired-source.zip) | 全局缓存配额、活动资源保护、旧会话目录回收 |
| 扩展入口 | [bootstrap.ts](../prototype/src/bootstrap.ts) | 注册 CustomReadonlyEditorProvider、命令、快捷键与专用空窗口 |
| 阅读宿主 | [reader-provider.ts](../prototype/src/reader-provider.ts) | 面板占用、渲染提交、版本淘汰、自动刷新、旧快照、资源与编码重试 |
| 文件读取 | [files.ts](../prototype/src/files.ts)、[limits.ts](../prototype/src/limits.ts) | 严格解码、只读有界读取、路径解析、图像验证和输入限制 |
| 渲染 | [pipeline.ts](../prototype/src/rendering/pipeline.ts)、[worker-client.ts](../prototype/src/worker-client.ts) | markdown-it、安全 HTML、只读任务列表、代码高亮、标题/资源索引、稳定块与可终止 Worker |
| 页面 | [ui](../prototype/src/ui/)、[reader.css](../prototype/media/reader.css) | 页面工具栏、底部状态、树形大纲、查找、设置、位置恢复和焦点处理 |
| 开发后备 | [reading-state.ts](../prototype/src/reading-state.ts) | 不启动 Host 时的开发 JSON 状态；正式独立入口以 SQLite 为准 |
| 发布 | [package.ps1](../scripts/package.ps1)、[notices.mjs](../scripts/notices.mjs) | 自包含 win-x64 程序、专用扩展、资源哈希、第三方声明和 ZIP |

入口文件 `extension.ts`、`render-worker.ts`、`shell.ts`、`webview.ts` 仍存在，但已转接到拆分后的实现模块。

## 3. 已实现的阅读行为

### 3.1 独立打开

- EXE 无参数显示起始页；命令行、窗内选择、最近记录、文档链接和原生拖放都进入同一阅读路由。
- 后缀支持 `.md`、`.markdown`、`.mkd`，大小写均可；一次命令行批次最多 100 项，逐项返回结果。
- 同文件使用规范路径和 Windows 文件身份复用所有者；不同目录同名文件独立，硬链接别名复用；别名被原子替换成独立文件后重新拆分。
- 显式新窗口使用独立的 VS Code 用户目录；窗口之间共享产品级偏好和记录。
- 启动器和服务合并在一个 EXE，通过不同参数运行。服务空闲约 2 秒退出，查询状态不会使其长期驻留。
- 当前用户注册打开方式和快捷方式，不改写 Windows UserChoice；默认应用由用户在 Windows 中选择。

### 3.2 正文与大纲

- 基础 Markdown、表格、围栏/缩进代码高亮和原文复制、不可编辑的任务列表、安全 HTML。
- 合法 `../` 栅格图片通过验证后复制到只读阅读缓存，仅授权该文档的缓存目录；不扩大到整盘资源根目录。
- 渲染结果同时产生正文、标题、链接、代码、图片和稳定块索引；不另用正则解析大纲。
- 大型正文只发送分片表示，分帧构建后再整体提交；避免同时发送完整 HTML 与重复分片。
- 大纲支持跳级标题、重复标题、过滤时保留祖先、折叠/展开、设置默认层级、长标题换行/省略、隐藏、拖动宽度、键盘操作和阅读跟随。
- 页面缓存标题位置，滚动时使用二分定位当前章节；不会在每次滚动时遍历所有标题测量布局。

### 3.3 查找与导航

- 自有查找组件索引可见正文文字，支持跨内联节点的字面查询、前后匹配、结果数和实际浏览器 Range 高亮。
- 不索引工具栏、复制按钮或大纲；结果最多 5000 个。切换页面清空查询，成功刷新后重新计算当前查询。
- 文内和跨文档跳转记录来源位置，提供前进/后退；跨窗口目标复用既有所有者，导航历史随路由交接。
- 导航请求和内容版本均校验，隐藏页重建可重新取得待执行导航；旧页面索引不能操作已提交的新内容。
- 刷新正在分片构建时，屏幕仍显示的旧正文继续使用其原有的代码/链接索引；新 DOM 提交后再淘汰它。

### 3.4 状态、刷新与恢复

- 保存稳定块、章节、上下文、源行和进度比例等阅读位置；恢复有时间/校正次数上限，用户主动滚动会取消校正。
- 最近阅读 100 条、最近关闭 20 条；重启不自动重开文档集合，手动重开时恢复位置。
- 偏好有校验和修订号，跨窗口广播；字号、主题、宽度、大纲等设置不形成循环回写。
- 严格 UTF-8/BOM、GBK、GB18030 只读解码；初次失败面板仍持有交互占用，允许在原页面选编码后重试。
- 文档父目录通知、精确文件过滤及轮询共同发现普通/原子保存；图片也有精确目标监视和后备轮询，旧引用的监听会移除。
- 删除、读权限变化、超限、渲染失败保留旧快照；失败版本不会替换已显示正文，也不会创建源文件。
- 服务崩溃后，仍打开的窗口重新登记面板和租约，服务重建占用；通过 PID 和启动时间识别存活扩展进程。

## 4. 保护、隔离与运维

输入限额、图像帧数/解码预算和说明以 [USAGE.md](../USAGE.md) 与代码常量为准。大文件提示可受控继续，硬限制不可绕过；Worker 超时/取消会真正终止工作线程。单行检查逐字符计数，避免把极多空行拆成巨型数组。

网络文件的元数据、路径检查和读取可在辅助进程中执行，超时后终止进程；正文的文件 I/O 不进入渲染 Worker。网络图片仅允许文档原有共享，轮询按有限数量分批执行。

每个页面实例只获取一次 VS Code API，消息携带页面 token、实例 ID 和启动时间；隐藏页重建后拒绝旧实例的迟到消息，内容版本另行校验。Host 请求还校验窗口会话和租约。正文链接/代码由宿主保存的索引解析，不信任页面传入任意命令或代码文本。脚本、iframe、事件属性、危险 URL、伪造宿主动作属性均不能进入正文执行环境。

专用配置关闭自动保存、热退出、窗口恢复、临时预览复用、自动更新、遥测和实验入口；专用用户目录与扩展目录不写入日常 VS Code 配置。必要工具栏和底部状态由自有页面实现，大纲宽度也在页面中控制。

SQLite 拒绝更高 schema，打开时检查完整性，每天最多生成一份启动备份，不自动重置损坏数据。偏好以当前默认值合并已保存值；默认模板更新不会把用户阅读偏好改回默认。批次请求按编号及请求哈希持久去重，并校验相同编号不同内容的冲突。

资源缓存全局预算 256 MiB，保护活动文档资源；较旧的非活动资源可淘汰。正常启动和新建窗口时回收可确认退出的会话配置，仅保留最近 3 个非活动目录，跳过未知命名、活动进程和重解析点。该机制不会删除阅读数据库、源文档或用户资源。

发行包包含运行库、固定版本的扩展资源、第三方声明、操作说明与逐文件 SHA-256 清单。升级和手动恢复方式见使用说明。

## 5. 与原规格的明确调整

| 项目 | 本轮实现 |
| --- | --- |
| 原生 Markdown Preview | 使用公开 CustomReadonlyEditorProvider 自有只读 Webview，获得 URI、通信和可控资源范围 |
| VS Code 最低版本 | 从旧 P0 的 1.90.0 提高到已验证的 1.148.0；新清洗依赖要求更高 Node 运行时，未承诺旧宿主可运行 |
| 数学和图表 | 不载入 KaTeX/Mermaid；保留普通文本和可复制代码 |
| 任务列表插件 | 使用固定 `markdown-it-task-lists@2.1.1`，输出再转换为不可编辑状态，未使用规划中的替代插件 |
| 页面布局 | 工具栏、查找、大纲和底部状态都属于自有页面，不依赖工作台开放不存在的布局 API |
| 拖放边界 | 支持明确的原生拖放窗口；无法彻底拦截 VS Code 工作台外框的文件夹拖入，提供提示与空阅读窗口恢复 |
| 安装与更新 | 完整目录/ZIP 加当前用户注册、手动更新；本轮未增加 MSI、自动升级服务或静默更改默认应用 |

这份报告描述实际交付行为，不将历史文档的所有设想直接标记为完成。

## 6. 验证结果与证据

验证环境由 [environment.json](verification/r1-20261128/environment.json) 记录：Windows 10 专业工作站版 10.0.19045、AMD64、VS Code 1.148.0、宿主 Node 24.22.1、开发 Node 24.19.0、SDK 10.0.404、自包含运行库 10.0.15。本机成功运行不等于声明所有 Windows 版本或后续 VS Code 版本均已验证。

| 验证 | 结果 | 证据 |
| --- | --- | --- |
| TypeScript 类型检查与构建 | 通过 | [扩展测试日志](verification/r1-20261128/extension-tests.txt) |
| 核心、扩展宿主、DOM、编码、状态、启动脚本 | 73 项通过 | 同上 |
| Host 发布与原生自检 | 通过 | [Host 测试日志](verification/r1-20261128/host-tests.txt) |
| 实际命名管道：坏 JSON/UTF-8、错误类型、超大帧、持久重试、请求冲突、强制重启、只读元数据 | 通过 | 同上；[测试源码](history/VscMdr-0.2-retired-source.zip) |
| 完整发行包、真实 VS Code 与 Chromium 页面 | 19 项通过 | [standalone.json](verification/r1-20261128/standalone.json)、[运行日志](verification/r1-20261128/standalone-tests.txt) |
| 关闭重开后的正文锚点与滚动位置 | 同一正文块，1200 px → 1200 px | [位置记录](verification/r1-20261128/position.json) |
| 普通阅读的源文档/图片与源目录只读 | 实际哈希和目录比较 | [readonly.json](verification/r1-20261128/readonly.json) |
| 实际阅读页面 | 已保存 | [reader.png](verification/r1-20261128/reader.png) |
| 普通 GUI 入口打开本项目 README | 启动成功、源哈希未变 | [GUI 记录](verification/r1-20261128/gui-launch.json)、[项目截图](verification/r1-20261128/project-readme.png) |
| 发行文件清单及 ZIP 校验 | 逐文件校验 | [artifacts.json](verification/r1-20261128/artifacts.json) |
| npm 和 NuGet 已知漏洞扫描 | 本轮扫描均未报告已知漏洞 | 依赖固定在 package-lock.json 与 packages.lock.json |

实机脚本启动打包后的 EXE，通过真实 Chromium 上下文和 Range/DOM/CSS 查询验证，不用模拟 Webview 代替。每次使用专门的临时产品状态、专用 VS Code 用户目录及仅测试时启用的调试端口，退出时仅关闭该次测试的阅读窗口。

实机覆盖扩展登记前的冷启动服务崩溃、打开与上级图片、大纲过滤/折叠、跨内联查找、真实 CSS 偏好、源目录只读、外部原子保存、同名不同路径、前进/后退、双窗口并发复用、硬链接拆分、服务被强制结束后的重连、GBK 原页面恢复、源文件删除与恢复、大型正文分片、关闭重开位置恢复及重启空起始页。逐项结果在 JSON 中记录，失败不能靠只显示保护提示算作通过。

## 7. 尚需人工或环境验收的边界

- 实际挂载 UNC 的打开、断连、同共享图片与网络轮询；真实超过 260 字符的路径全链路。
- 系统“打开方式”的默认选择、资源管理器多选、快捷方式卸载边界和原生拖放的真实鼠标操作。
- 系统剪贴板内容、物理快捷键转发、辅助技术和不同 DPI/缩放下的交互。
- 磁盘满、真实权限撤销、损坏数据库恢复与跨 schema 升级回退；目前只有代码保护和相关状态/协议检查，不能视为故障注入已完成。
- 多次性能基线、20 轮开关和至少 30 分钟的内存/进程长期测量；本轮不宣称达到未测量的启动、搜索或稳定性指标。
- Windows 11、其他 VS Code 渠道/版本及不兼容扩展组合；发行窗口仅装随包扩展，未测试混装第三方扩展。

上述未执行项目没有标成通过，另附 [环境验收边界](verification/r1-20261128/limitations.md) 和 [汇总结果](verification/r1-20261128/results.json)。当前交付是可独立打开与阅读的 R1 原型，不应据此宣称设计文档的全部 32 个综合验收场景均已完成。

## 8. 复现命令

从仓库根目录运行：

```powershell
npm --prefix prototype ci
npm --prefix prototype test
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1 -Zip
node --test tests/host.cjs
$env:VSCMDR_TEST_CODE = 'C:/实际目录/Microsoft VS Code/Code.exe'
node tests/standalone.cjs
npm --prefix prototype run docs:sync
npm --prefix prototype run docs:check
```

Host 协议测试不需要打开 VS Code；实机脚本需要可用的 GUI 桌面及符合条件的 Code.exe。显式设置 `VSCMDR_TEST_CODE` 可避免依赖本机 `.audit` 下旧的测试副本。测试目录用于复现时保留证据，不能把测试服务根目录当成日常产品数据。
