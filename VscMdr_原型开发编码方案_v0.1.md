# VscMdr 原型开发编码方案

文档版本 0.1 修订1  
制定日期 2026年11月28日  
目标产物 可打开本地 Markdown 并只读展示的 P0 原型，以及完整首版的后续编码路线  
配套源码 [prototype](prototype/README.md)

## 一 开发目标与依据

P0 必须打通真实文件链路：从起始页或命令选择本地 Markdown，取得真实路径，按 UTF-8 读取，在可终止工作线程中生成 HTML，进入自有只读 Webview，展示正文、大纲、代码和本地图片。不能用写死的演示正文、源码编辑器或普通原生预览命令代替这一链路。

本方案使用以下三份文档。需求总纲和开发大纲均采用 1.0 修订1，产品构想中的早期全文搜索设想不进入开发范围。

| 依据 | 对编码的约束 |
| --- | --- |
| [开发需求总纲](VscMdr_开发需求总纲_v1.0.md) | 只读、本地优先、多窗口全局去重及首版必需能力。 |
| [产品构想](VscMdr%20产品构想与总体设计思路文档.md) | 基于 VS Code、复用渲染技术、正文与标题导航优先。 |
| [分步骤开发大纲](VscMdr_分步骤开发大纲_v1.0.md) | 自有承载、单程序双模式、验证次序、输入保护和验收。 |

[文档核查说明](VscMdr_文档核查与修订说明.md)作为技术边界补充。原生 Preview 面板不承担本原型的通信或界面控制，`markdown.api.render` 也不作为默认依赖。

### 阶段完成定义

P0 完成的判断是“真实文件可选、内容能渲染、展示只读、失败明确、源码能构建”。它是完整首版的一个开发阶段。公式、Mermaid、全文档查找、状态记忆、拖放和全局协调仍按原需求完成，不能因 P0 尚未提供就从首版删除。

本次交付包括实际源码与文档代码附录。本轮核查后，类型检查、构建及 53 项自动检查通过；另在真实 VS Code 1.148.0 中通过 6 项扩展宿主集成检查，包括页面 DOM 渲染回执。完整首版和视觉交互仍有待办，详见 [原型编码核查报告](VscMdr_原型编码核查报告_v0.1.md)。

## 二 原型范围与首版对应

| 能力 | P0 源码状态 | 完整首版的后续工作 |
| --- | --- | --- |
| 选择真实文件并展示 | 已提供；支持多选和命令 URI 参数。 | 接入正式 Host、Shell 双击和统一批次路由。 |
| 基础 Markdown 与表格 | 已提供成熟解析器。 | 补齐任务列表、允许的安全 HTML 和语法对比样本。 |
| 代码高亮与复制 | 已提供；复制由扩展写系统剪贴板。 | 扩展语言覆盖、样式和大代码性能验证。 |
| 本地图片与相对路径 | 已提供受限栅格图片，含合法 ../ 路径和基本画布像素预算。 | 资源缓存、更多格式、动画帧预算及必要远程资源策略。 |
| 标题大纲 | 已提供层级缩进、点击和基本滚动高亮。 | 折叠、过滤、显示设置、异步布局精确校准。 |
| 文档与章节链接 | 已提供，网站进入默认浏览器。 | 全局路由、导航栈、后退前进和跨窗口返回。 |
| 多标签 | 复用 VS Code 标签。 | 全局占用、关闭栈及正式生命周期。 |
| 去重 | 当前窗口内按真实路径复用。 | C# 协调服务、跨窗口去重及硬链接身份。 |
| 主题 | 页面使用 VS Code 颜色，代码样式随其主题类别切换。 | 专用偏好界面、字体字号行距及宽度同步。 |
| 刷新 | 已提供手动刷新，失败保留并标明旧快照。 | 文件监听、原子替换和位置恢复。 |
| 公式与 Mermaid | 未实现；相关源码仍按普通 Markdown 内容展示。 | P1 统一打包 KaTeX 与 Mermaid，正常样本须图形呈现。 |
| 自有查找与阅读记忆 | 未实现。 | P1 至 P2 完成，不能以原生查找私有状态替代。 |
| 编码 | P0 支持 UTF-8 和 BOM。 | P1 增加 GBK、GB18030 选择及文档级记忆。 |
| 拖入与 Shell 关联 | P0 拒绝页面拖放并提示使用文件选择。 | P2 验证真实 URI 拖入、拒绝目录及当前用户关联。 |
| 独立启动 | 提供隔离开发会话脚本。 | P3 发布正式单可执行文件，不要求用户装开发工具。 |

P0 不提供编辑、保存、自动保存、文件改名、目录树、文档库和跨文件搜索。原始 HTML 在 P0 中转义显示，这与首版“允许的 HTML 安全展示”不同，后续需明确补齐。

## 三 技术栈与版本固定

| 项目 | 本次采用 | 用途 |
| --- | --- | --- |
| VS Code 编译 API | @types/vscode 1.90.0，engines 为 ^1.90.0。 | API 编译基线；不代表已实测所有满足区间的版本。 |
| Node.js | 本次构建环境为 24.19.0。 | 开发构建和测试；扩展实际运行使用 VS Code 自带 Node。 |
| npm | 本次为 11.17.0。 | 依赖安装和锁定。 |
| TypeScript | 5.9.3。 | 严格类型检查。 |
| esbuild | 0.28.2。 | 分别打包扩展、工作线程和浏览器脚本。 |
| markdown-it | 14.3.3。 | 解析 Markdown 并输出 token 与 HTML，更新已公告的耗时漏洞修复。 |
| image-size | 2.1.0，Node 要求 >=18。 | 仅解析受允许图片文件头的尺寸，不承担完整图像解码。 |
| highlight.js | 11.12.0，common 语言集合。 | 对已识别语言生成安全代码高亮。 |
| @types/markdown-it | 14.2.0。 | 解析器类型。 |
| @types/node | 20.19.43。 | 避免无意采用较新 Node 专属接口。 |
| 前端框架 | 原生 TypeScript 与 CSS。 | P0 不引入 React 或独立前端服务。 |
| DOM 测试 | linkedom 0.18.12，仅开发依赖。 | 执行打包后的真实页面脚本；几何布局及主题事件使用替身。 |

所有直接依赖固定精确版本，随附 package-lock.json 记录间接依赖。后续采用 npm ci 重建；升级依赖须重新验证源码、渲染、线程与离线资产，不将“最新版本”作为浮动依赖写入代码。

只读承载采用公开的 CustomReadonlyEditorProvider。其只读模型不需要实现保存、撤销和备份接口，但仍需要自行维护刷新和面板状态。[Custom Editor API](https://code.visualstudio.com/api/extension-guides/custom-editors)

解析器的 token 流同时作为标题、大纲、链接及图片引用的来源，避免另用井号正则重新解析 Markdown。[markdown-it 架构](https://github.com/markdown-it/markdown-it/blob/master/docs/architecture.md)

构建配置明确区分 Node 与浏览器平台；不能把 vscode 模块打进浏览器脚本。[esbuild 构建说明](https://esbuild.github.io/getting-started/)

## 四 原型架构与打开流程

~~~mermaid
sequenceDiagram
    participant U as 用户
    participant E as VS Code 扩展
    participant F as 只读文件服务
    participant W as 渲染工作线程
    participant V as 自有 Webview
    U->>E: 点击打开并选择真实文件
    E->>F: realpath 后验证文件与后缀
    E->>E: openWith 自有只读 Provider
    E->>V: 注册监听并加载可信页面
    V->>E: ready 与会话 token
    E->>F: 有界读取并严格 UTF-8 解码
    E->>W: Markdown 字符串与取消控制
    W-->>E: HTML 标题 链接 图片及代码数据
    E->>F: 按源文件位置解析和读取本地图片
    E->>V: render 与内容版本
    V->>V: 填充正文 大纲 状态与本地图片
    U->>V: 点击标题 复制代码或文档链接
    V->>E: 受限动作与版本及索引
~~~

### 启动入口

开发脚本启动一个新的专用 VS Code 用户数据目录，通过环境标记触发起始页。可选 FilePath 只传给专用扩展，由扩展调用自有只读打开流程；不把文件参数直接交给普通开发窗口。

注册两个用户命令：

| 命令 | 参数 | 行为 |
| --- | --- | --- |
| vscmdr.home | 无。 | 显示自有起始页和打开按钮。 |
| vscmdr.open | 可选 vscode.Uri。 | 有 URI 时验证并打开，否则显示可多选文件对话框。 |

自定义编辑器标识统一为 `vscmdr.reader`，清单注册、代码注册和 openWith 调用必须完全一致。清单 priority 使用 option，只有专用环境的文件关联把它作为默认，不改变普通开发环境的 Markdown 行为。

### 从路径到文档

1. showOpenDialog 限定文件选择，允许 .md、.markdown、.mkd。
2. canonicalMarkdown 使用 realpath 得到真实路径，检查后缀及普通文件；文件不存在时抛错，不调用会创建缺失文件的打开方式。
3. 当前扩展维护 Map，键为真实路径，值为当前只读会话；另维护正在打开的 Promise，合并同文件的并发请求，失败后释放。
4. 同路径已存在时直接 reveal。普通再次激活不重新渲染，不重置位置；明确章节请求单独发送 jump。
5. 不存在时执行 `vscode.openWith(uri, "vscmdr.reader", { preview: false })`。
6. Provider 注册面板和消息监听后再赋值 webview.html，避免丢失前端首次 ready。
7. 前端 ready 后才读取和渲染正文。失败留在只读页面，显示原因，绝不回退到文本编辑器。
8. 明确章节按请求序号处理，较旧请求不能覆盖较新目标；已知会话可直接复用。旧快照中的当前文档锚点不重新要求磁盘文件存在。

P0 的 Map 不是全局锁。另一个 VS Code 窗口具有独立扩展宿主，后续必须接入跨进程协调，不得把当前逻辑宣称为全局去重。

## 五 工程结构与文件职责

~~~text
prototype/
  package.json                 扩展清单 命令 关联和依赖
  package-lock.json            安装生成的精确锁文件
  tsconfig.json                类型检查
  scripts/build.mjs            三类运行环境的打包
  scripts/start.ps1            隔离开发会话启动
  src/protocol.ts              消息与数据类型及入口校验
  src/limits.ts                文档 图片和结构预算
  src/files.ts                 真实路径 有界读取 解码和资源
  src/render-worker.ts         Markdown token HTML及引用表
  src/worker-client.ts         线程超时 取消和终止
  src/shell.ts                 可信页面骨架和 CSP
  src/extension.ts             命令 Provider 会话及路由
  src/webview.ts               正文 大纲 消息和交互
  src/core.ts                  自动测试使用的核心导出
  media/reader.css              页面布局
  examples/docs/演示 文档.md     示例正文
  examples/关联文档.md           关联跳转
  examples/images/示意 图.png    上级目录图片
  tests/core.test.cjs            核心自动测试
  tests/extension.test.cjs       模拟扩展宿主 会话和竞态
  tests/webview.test.cjs         执行实际页面脚本的 DOM 检查
  tests/startup.test.cjs         PowerShell 与启动参数检查
  tests/helpers.cjs              测试用 VS Code 公共接口替身
  tests/vscode/run.cjs           真实扩展宿主集成入口
  scripts/sync-doc.mjs           生成和检查完整源码附录
  verification/                 本轮真实宿主验证记录
  dist/                        生成产物
~~~

扩展包依赖、工作线程和前端脚本均本地构建，运行时没有 localhost 服务或 WebSocket。dist/core.cjs 仅供测试；正式打包应排除测试入口及开发附件。

## 六 文件读取编码和资源

### 有界读取

P0 先取得只读文件句柄，检查类型和大小，再每次读取最多 64 KiB。即使文件在 stat 后增长，也会在累计字节超过上限时停止，不使用“先检查大小，再无限制 readFile”的形式。

| 限制 | P0 值 | 触发行为 |
| --- | --- | --- |
| 文档字节 | 2 MiB。 | 显示原型上限错误，不截断显示。 |
| 单行长度 | 65,536 个 JavaScript 字符长度单位。 | 停止渲染并解释。 |
| 单图字节 | 2 MiB。 | 该图显示缺失状态，其余正文保留。 |
| 每次渲染图片总字节 | 8 MiB。 | 超出图片不加载，正文给出提示。 |
| 单图边长及画布像素 | 8,192 像素、1,600 万像素。 | 超出后显示缺失提示。 |
| 每次渲染引用画布像素 | 合计 3,200 万像素。 | 后续超额资源不进入页面。 |
| 图片引用 | 100 个。 | 后续引用显示超过原型上限。 |
| 标题 | 2,000 个。 | 拒绝过于复杂结构。 |
| 解析 token | 50,000 个，包含 inline 子节点。 | 拒绝过大结构，避免大量 DOM 元素。 |
| 高亮单代码块长度 | 32,768 个字符长度单位。 | 超出后保留完整代码，但不执行高亮。 |
| 输出 HTML 字符长度 | 4 MiB 对应的字符长度上限。 | 超过时不传入页面。 |
| 单次工作线程时间 | 3 秒。 | 终止实际线程后返回错误。 |

这些是 P0 的保守工程预算，不替代开发大纲中基于真实常用文档重新校准的参数。图片像素预算只计算文件头画布，不统计所有动画帧；token 上限也不是精确的最终 DOM 或总内存预算。P1 继续补齐动画、布局和内存管理。

UTF-8 采用 fatal 解码，不能识别时明确失败；BOM 不进入正文。P0 不推测 GBK、不写回编码，也不要求用户把原文件交给阅读器转换。后续通过独立 DecodeService 增加只读编码选择。

### 图片与相对路径

图片 renderer 不把原始 src 直接放入正文，而是记录图片索引和原始引用。扩展按源文件的 file URL 解析引用，实际读取并检查 PNG、JPEG、GIF、WebP 或 BMP 的文件头及画布尺寸，再生成受限 data URI 传给页面。文件头检查不保证完整图像有效，页面还需将浏览器解码失败的图片替换为文字提示。

这样无需打开工作区，也无需把文档父目录加入 Webview 的 localResourceRoots。合法 ../ 图片由扩展读取，页面只接收实际图片字节。图片不存在、格式不支持或超限时，显示提示与 alt 文本，正文仍可阅读。

P0 不加载 SVG、网络图片、任意 HTML 嵌入或外部样式。首版需增加合适的净化、资源映射和缓存；不能简单将所有协议和目录全放开。

自动图片读取不跨入其他 UNC 共享：本地文档不自动读取 UNC 图片；UNC 文档仅允许同服务器及同共享内资源。链接的显式点击与自动图片加载分开处理。实际挂载共享、映射盘和系统 I/O 超时仍需实机验证。

### 链接解析

resolveReference 使用 URL 与 fileURLToPath，保留合法编码路径；路径中的 %23 与链接片段的 # 必须区分。只有 file、http、https 被接受，command、javascript 等协议拒绝。

空片段 # 表示文首；无片段表示普通文件打开，两者不能都转成 undefined。中文片段解码失败时清楚报错，不猜测另一个章节。

## 七 渲染管线与大纲

### 解析和代码高亮

工作线程创建独立 markdown-it 实例，关闭原始 HTML，打开 linkify，保留常见段落、列表、引用、表格、删除线和代码。高亮只处理已注册语言且在预算内的代码；其他情况转义后原样展示。

围栏及缩进代码块的可复制文本保存在 codeBlocks 数组，展示 HTML 与复制文本分离。缩进代码的内容遵循 Markdown 解析后的逻辑缩进；围栏代码保留其内容。高亮异常时退回转义代码。点击复制只提交索引，扩展取权威数组中的文本调用系统剪贴板，不从页面按钮或高亮标签反推内容。

### 标题标识

同一次 token 解析产生标题层级、源行及顺序。标题文本包含普通文字和行内代码，代码块里的井号不成为大纲节点。

语义锚点与 DOM 标识分开：

~~~text
Markdown 标题     # open
语义锚点          open
真实 DOM id       vscmdr-heading-open
重复标题锚点      open-1
~~~

DOM 命名空间防止文档标题与顶部 open 按钮、底部 path 等界面 id 冲突。文档链接使用语义锚点，前端跳转时加上命名空间，不要求用户修改已有章节链接。

P0 锚点算法保持自有链接一致，未声称对所有原生预览锚点逐项完全兼容。P1 要增加重复标题、标点、转义、Setext 及原生样本对比。

### 大纲交互

前端创建大纲按钮，用 textContent 设置标题；不把标题作为未经处理的 HTML。层级采用 class 控制缩进。点击定位正文，滚动时突出当前章节，图片加载及窗口尺寸变化后重新判断进度。

P0 未实现过滤、折叠、可调宽度和完整异步布局恢复。后续将当前基本结构演进为 OutlineController 与 LayoutController，不能依赖原生侧栏像素控制接口。

## 八 消息协议与会话

### 数据对象

~~~typescript
interface Heading {
  id: string;
  text: string;
  level: number;
  line: number;
}

interface RenderOutput {
  html: string;
  headings: Heading[];
  links: string[];
  images: Array<{ id: number; href: string }>;
  codeBlocks: string[];
}

interface ReaderPayload extends RenderOutput {
  version: number;
  path: string;
  imageData: Record<string, string>;
  warnings: string[];
}
~~~

### 消息表

| 方向 | 类型 | 内容与约束 |
| --- | --- | --- |
| 页面到扩展 | ready | 会话首次就绪，不能无限重复触发读取。 |
| 页面到扩展 | open | 显示文件选择框，不接收页面传入的任意命令。 |
| 页面到扩展 | refresh | 刷新当前会话。 |
| 页面到扩展 | rendered | 当前 version，DOM 写入后的动画帧回执；不证明图片解码或视觉排版正确。 |
| 页面到扩展 | link | 当前 version 和非负 index，扩展查 links。 |
| 页面到扩展 | copy | 当前 version 和非负 index，扩展查 codeBlocks。 |
| 扩展到页面 | loading | 请求 version、路径，保留旧内容并显示读取状态。 |
| 扩展到页面 | render | 完整 ReaderPayload。 |
| 扩展到页面 | jump | 当前 version 和语义锚点。 |
| 扩展到页面 | error | 请求 version、错误与是否正在显示旧快照。 |
| 扩展到页面 | copied | 内容 version，在独立状态区域显示复制完成，保留旧快照告警。 |

所有消息携带当前页面 token；扩展先校验对象、动作、版本及整数索引，再读取会话中的权威数据。token 不代替消息白名单，也不是操作系统隔离机制。

前端只取得一次 acquireVsCodeApi 并保留对象；这是自有页面的官方消息通道，不与原生预览脚本共享。[Webview 消息说明](https://code.visualstudio.com/api/extension-guides/webview#passing-messages-from-a-webview-to-an-extension)

### 生命周期

~~~text
创建面板
  -> 加载可信骨架
  -> 等待 ready
  -> 读取文件
  -> 工作线程渲染
  -> 解析本地图片
  -> 发布新版本
  -> 只读展示

手动刷新
  -> 取消旧线程
  -> 尝试下一版本
  -> 成功替换
  -> 失败保留旧正文并标记旧快照

关闭面板
  -> 标记 disposed
  -> 取消线程
  -> 移除当前窗口占用
~~~

每次刷新增加 version，关闭、取消或版本失效的结果不能覆盖新页面。页面也校验渲染、读取和错误版本，已经排入动画帧的旧跳转须再次核对版本。文件读取在异步操作前后检查取消；这不等同于对尚未返回的 UNC 或系统文件操作提供强制中断，后续阶段需补充超时与恢复策略。

P0 使用 retainContextWhenHidden 保留已打开标签的 DOM 和位置；它会占用内存。正式版需根据常用标签规模选择状态重建与内存预算，不能无限保留所有页面。

## 九 只读与页面安全实现

1. 使用 CustomReadonlyEditorProvider，不提供 save、applyEdit、writeFile 或文档编辑事务。
2. 源文档与图片文件句柄只以 r 打开，原型源码中没有面向这些文件的写回路径。
3. 页面 enableCommandUris 为 false，脚本只来自打包资产；HTML 不启用编辑区。
4. 原文 HTML 被解析器转义，图片不使用原始可执行协议，链接在扩展侧验证。
5. CSP 默认拒绝，script-src 使用每页 nonce，connect-src、frame-src、form-action 和 base-uri 不放行。
6. localResourceRoots 仅包含扩展自己的前端资产目录，正文与资源通过受限消息传递。
7. 错误不回退为文本编辑器；旧快照必须标识。
8. 专用启动配置与普通 VS Code 分开，原型的临时用户数据不写入文档目录。

这是一套产品只读与公开接口约束，不能删除 VS Code 所有内置命令或阻止用户在其他软件中编辑文件。原始 HTML 转义是 P0 策略，不是已经实现了首版的完整安全 HTML 展示。

## 十 页面原型与交互

~~~text
VS Code 外层文档标签
+------------------------------------------------------------+
| VscMdr   打开 Markdown   刷新              只读 UTF-8         |
+------------------------------------------------------------+
| 警告或旧快照信息                                            |
+-------------------+----------------------------------------+
| 当前文档大纲       | 渲染正文                                |
| 一级标题          | 标题 段落 表格 图片                      |
|   二级标题        | 代码块及复制按钮                         |
|   二级标题        |                                        |
+-------------------+----------------------------------------+
| 只读  文件实际路径                                  进度    |
+------------------------------------------------------------+
~~~

起始页只保留打开提示和顶部操作，不伪造源文档。标题、大纲、正文和状态均由打开后的真实文件产生。无标题显示“本文没有标题”，空文件显示“文档为空”。

正文内只读不妨碍选择复制；宽代码与表格局部横向滚动。代码主题根据 VS Code 注入的主题类别切换，不使用操作系统配色判断代替工作台主题。

## 十一 构建启动与首次演示

### 开发准备

需要 Windows、可运行的 Microsoft VS Code、Node.js 和 npm。Node 只服务于此原型的构建和测试，不是正式最终用户版的额外运行前提。VS Code 安装路径由启动脚本探测或显式提供，不能假定当前 PATH 一定有 code 命令。

随附工程已经包含源代码和锁文件。若只从文档附录复制文件且没有锁文件，首次使用 npm install 生成锁文件；完整附带工程优先执行 npm ci。

### 构建

在当前工作区运行：

~~~powershell
Set-Location -LiteralPath 'D:/Codes/vscmd/prototype'
npm ci
npm run build
~~~

构建先执行严格类型检查，然后生成：

~~~text
dist/extension.cjs
dist/render-worker.cjs
dist/core.cjs
dist/webview/main.js
dist/webview/reader.css
dist/webview/code-light.css
dist/webview/code-dark.css
~~~

扩展和工作线程是 Node CommonJS，页面脚本是浏览器 IIFE。vscode 保持 external，由扩展宿主提供；工作线程不导入 vscode。源码映射供开发诊断使用，发布打包再决定保留范围。

### 启动起始页

~~~powershell
./scripts/start.ps1
~~~

标准安装探测不到时明确传入真实 Code.exe 路径：

~~~powershell
./scripts/start.ps1 -CodePath 'C:/实际安装目录/Microsoft VS Code/Code.exe'
~~~

路径示例必须替换为本机实际位置。若本机脚本执行策略要求单次进程执行方式，可在允许该方式的开发环境运行：

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File ./scripts/start.ps1 -CodePath 'C:/实际安装目录/Microsoft VS Code/Code.exe'
~~~

该命令只设置当前 PowerShell 进程的执行策略，不修改机器级配置。

### 直接打开演示文档

~~~powershell
./scripts/start.ps1 -CodePath 'C:/实际安装目录/Microsoft VS Code/Code.exe' -FilePath './examples/docs/演示 文档.md'
~~~

也可先进入起始页，点击“打开 Markdown”，选择实际 .md。未打开工作区也必须能显示正文，不需要把原文目录变成项目。

建议按下列顺序演示：

1. 打开 examples/docs/演示 文档.md，观察标题、表格、代码及上级目录图片。
2. 点击大纲中的“代码展示”，确认定位正文。
3. 复制代码并在其他程序粘贴，检查缩进和换行。
4. 点击关联文档链接，确认进入独立标签和目标章节。
5. 再次选择同一文件，确认当前窗口复用已有标签。
6. 选择其他目录的同名文件，确认不是按 README 等标签名误判。
7. 在其他程序修改文件，点击刷新，确认显示新内容。
8. 删除当前文件后点击刷新，确认旧快照告警，其他正文仍能操作。

### 启动隔离规则

脚本为每次执行创建 LocalApplicationData/VscMdr/prototype/session-*，在其中生成新的用户配置，避免 P0 继承上次标签和覆盖日常开发设置。扩展目录也使用产品专用位置；它不向文档目录写入配置。

脚本验证 Code.exe 产品元数据和最低版本，拒绝会覆盖隔离参数的相邻便携版 data 目录。从 VS Code 终端启动时，清理继承的 VSCODE_* 与 ELECTRON_RUN_AS_NODE，再在 finally 中恢复调用进程的原值。扩展只有在实际 globalStorageUri 位于本次专用会话目录内时，才执行专用启动和全局配置调整；配置调整失败不会阻止注册阅读器。

目标 VS Code >=1.104 时另外关闭内置 AI 界面；较早版本不生成该键。遥测、更新、推荐与实验等配置分别管理，不保证共享安装及系统没有其他网络活动。便携模式的目录覆盖行为见 [官方说明](https://code.visualstudio.com/docs/setup/portable)，AI 关闭设置见 [1.104 发布说明](https://code.visualstudio.com/updates/v1_104)。

脚本先关闭自动更新检查，autoUpdate 的初始值使用兼容编译基线的布尔值；扩展启动后通过公开 configuration.inspect.defaultValue 判断实际默认类型，再在专用用户数据中使用布尔或字符串关闭值，不读取工作台私有 JavaScript 推断 schema。

一次启动请求带会话标识，扩展记录已经消费的标识，避免开发环境手工重载扩展时无条件重放文件参数。正式版需将这套逻辑合并到 Host 与窗口登记协议。

P0 会话目录目前不自动回收，不具备正式版的配置迁移及有界缓存策略。开发运行时不要把 prototype 当作日常 VS Code 配置目录。

## 十二 按文件编码与联调顺序

| 顺序 | 编码对象 | 要完成的行为 | 当步验证 |
| --- | --- | --- | --- |
| 01 | package.json 与 tsconfig | 清单标识、命令、只读 Provider、严格类型。 | 编译器识别所有注册项，标识一致。 |
| 02 | scripts/build.mjs | Node、工作线程和浏览器三类资产。 | 生成文件与运行引用路径一致。 |
| 03 | files.ts | 普通文件、真实路径、有界读取和 UTF-8。 | 存在、缺失、目录、BOM、超限。 |
| 04 | protocol.ts | 输入白名单、版本和索引。 | 非法对象和未知动作被拒绝。 |
| 05 | render-worker.ts | token、HTML、大纲及引用表。 | 真实 Markdown 渲染，原文不执行脚本。 |
| 06 | worker-client.ts | 超时、取消、退出与实际终止。 | 对永不返回线程执行终止测试。 |
| 07 | shell.ts 与 reader.css | 顶部、大纲、正文、底部和 CSP。 | 所有 DOM id、资产和 nonce 一致。 |
| 08 | extension.ts | 文件选择、Provider、会话和路由。 | ready 后加载，错误不进入源码。 |
| 09 | webview.ts | 正文、大纲、复制、链接和状态。 | 消息版本、章节命名空间及文本更新。 |
| 10 | scripts/start.ps1 | 专用用户数据及真实文件参数。 | PowerShell 语法、路径含空格、专用窗口。 |
| 11 | 示例与测试 | 固定样本和真实文档只读验证。 | npm test 及人工操作清单。 |

每一步先通过局部检查再联调，不能先做界面占位后把真实文件加载留到末尾。源码附录提供这些文件的完整内容，没有省略号形式的核心函数。

## 十三 完整首版的后续编码方案

### P1 补齐渲染与阅读交互

先将 P0 的文件解码、渲染和页面状态抽成可替换服务，保留同一个真实文档 URI。

| 模块 | 具体编码任务 | 完成条件 |
| --- | --- | --- |
| DecodeService | UTF-8 失败时只读选择 GBK 或 GB18030，保存文档编码覆盖。 | 中文恢复正确且源字节不变。 |
| MarkdownPlugins | 完整任务列表、允许的安全 HTML、与原生基准一致的常用标题及链接。 | 固定语法样本逐项通过。 |
| MathRenderer | 固定 KaTeX 版本、行内与块级插件、离线字体和样式，控制宏及不可信输出。 | 公式实际排版，错误局部显示。 |
| DiagramRenderer | 固定兼容 Mermaid 版本，手动异步渲染、严格安全、净化 SVG 与布局回报。 | 图形实际呈现，不显示源码代替。 |
| ResourceService | 资源缓存、MIME 和像素预算、按文档引用授权及额度回收。 | 合法上级目录资源可读，失效不阻断。 |
| OutlineController | 展开折叠、过滤保留祖先、长标题模式和可调宽度。 | 与活动文档一致。 |
| FindController | 自有查找条、可见文本映射、Range 高亮、前后及无结果。 | 切换清空、刷新重算、无源码或跨文件搜索。 |
| LayoutController | 内容版本与布局版本分离，等待字体、图表和本地图片，有界校准。 | 用户主动滚动后旧恢复不再跳回。 |
| PreferencesService | 主题、字号、行距、正文与大纲宽度。 | 页面可调整并保留，排版更新不丢章节。 |

KaTeX 可使用 renderToString 在受控管线生成排版字符串，但 CSS 和字体仍需单独打包；宏作用域不能跨越不可信文档共享。[KaTeX API](https://katex.org/docs/api)

Mermaid 版本必须匹配实际 VS Code 的 Electron、Chromium 及相应运行位置，不能按构建机 Node 版本直接决定。当前官网对新版本声明了新的 Node 和浏览器要求，P1 选定版本后再固定兼容矩阵。[Mermaid 使用说明](https://mermaid.js.org/config/usage.html)

新增允许 HTML 和 SVG 时先引入明确净化策略，再调整样式所需资源规则。不得为了渲染成功开放文档脚本、unsafe-eval、外部任意脚本或本地网络桥。

### P2 补齐状态与跨窗口路由

正式代码将 P0 的本地 Map 改为协调接口的单窗口实现，然后替换为命名管道客户端。不得把渲染 HTML 和文档正文塞进协调协议。

建议接口如下；这是后续模块契约，不是 P0 已实现的服务：

~~~typescript
type OpenOrigin =
  | 'picker' | 'shell' | 'drop' | 'link'
  | 'recent' | 'restore' | 'history';

interface OpenIntent {
  requestId: string;
  batchId?: string;
  windowSessionId: string;
  documentUri: string;
  fragment?: string;
  origin: OpenOrigin;
}

type ClaimResult =
  | { kind: 'reuse'; ownerWindow: string; panelId: string }
  | { kind: 'reserved'; reservationId: string; targetWindow: string }
  | { kind: 'pending'; originalRequestId: string }
  | { kind: 'error'; message: string };

interface WindowCoordinator {
  claim(intent: OpenIntent): Promise<ClaimResult>;
  confirm(reservationId: string, panelId: string): Promise<void>;
  release(documentUri: string, panelId: string): Promise<void>;
}
~~~

C# 只创建一个 Host 工程，单个 VscMdr.exe 支持短命令客户端与长期协调服务模式。协调服务采用当前用户 ACL 的命名管道，消息有版本、长度上限、请求号及会话号；建议采用长度前缀 UTF-8 JSON，禁止任意远程命令执行。

必须依次实现：

1. 客户端连接和单实例选主，服务先监听再启动窗口。
2. 窗口真实会话登记与激活时间，区分普通开发窗口。
3. 规范路径与文件标识，UNC 与大小写敏感环境明确回退。
4. 原子预留、确认、失败释放、并发等待、请求去重。
5. 批次开始固定默认目标、逐项错误、最终激活和取消。
6. 最后一窗关闭且无任务时延迟退出；排空阶段返回重试，不丢已确认请求。
7. 服务重启由仍存活窗口重新登记，不重开历史窗口。
8. 当前用户文件关联及原始文件 URI 拖入验证；文件夹在自有区域拒绝。
9. 阅读位置、最近阅读、关闭栈及偏好的单点原子保存。
10. 文内和跨文档导航栈，显式历史位置高于普通重新激活。

状态对象建议分为 positions、recent、closed、preferences 和格式版本。窗口与面板占用只描述当前活跃会话，不作为重启自动打开的清单。

位置恢复优先级为明确章节、历史回放目标、普通已开文档当前位置、手动重开记录、文首。文件改动后按锚点、文本上下文和邻近位置回退。

### P3 外部刷新发布与运维

1. 监听已打开文档及引用资源的变化，合并事件，兼容原子保存；不递归建立文档库。
2. 每次刷新产生内容版本，取消旧任务、重新计算大纲和查找、等待布局后恢复位置。
3. 只读与编辑入口、拖放边界、工作台误开目录和前台激活在实际 Windows 上验证。
4. 运行配置改为有格式版本的产品管理模板，区分强制键、用户偏好和未知配置，差量升级。
5. 更新时排空自身服务、确认进程退出，再替换匹配的程序、扩展、字体及图表资产。
6. 迁移前备份，失败同时回退程序、配置与兼容状态，不只替换 exe。
7. 正式发布不依赖用户安装 Node、npm 或 .NET SDK；Host 自包含发布，扩展和资产随包提供。
8. 完成总纲全部 14 项与大纲补充边界验收，列出实际验证版本和已知限制。

## 十四 原型与完整验收的对应

| 总纲编号 | P0 覆盖 | 首版还需完成 |
| --- | --- | --- |
| 01 | 选择文件和隔离开发入口。 | 正式桌面、双击、受支持拖入及安装包。 |
| 02 | 当前专用窗口内阅读。 | 多阅读窗口目标规则。 |
| 03 | 当前窗口真实路径复用。 | 全部窗口去重、文件标识及竞态。 |
| 04 | 原生标签及保留 DOM 的位置。 | 最近关闭恢复、持久位置和跨窗口生命周期。 |
| 05 | 基础语法、表格、高亮和复制。 | 公式、Mermaid、完整任务列表及样式样本。 |
| 06 | UTF-8 中文空格路径、本地栅格图及 ../。 | 更多资源策略、像素与缓存预算。 |
| 07 | 文内和跨文档章节、系统浏览器。 | 后退前进、跨窗口返回上下文。 |
| 08 | 层级、点击和基本滚动高亮。 | 折叠、过滤、刷新及异步布局保证。 |
| 09 | 未提供。 | 自有文档查找全部能力。 |
| 10 | 每次新开发会话不恢复旧集合。 | 最近阅读、位置持久与手动重开。 |
| 11 | 手动刷新与旧快照提示。 | 外部自动监听和精确位置回退。 |
| 12 | 只读模型、独立开发配置及哈希测试。 | 完整真实入口和发行版隔离验收。 |
| 13 | 本地离线基础内容和工作台主题适配。 | 公式图表离线、完整偏好持久。 |
| 14 | 保守输入限额、线程终止、局部错误。 | 常用规模、长时间稳定与升级异常。 |

P0 的局部覆盖不能把整项首版验收标记为通过。开发阶段可先演示“打开并展示”，首版交付仍必须完成最后一列。

## 十五 测试计划和当前验证结果

### 已执行的自动检查

~~~powershell
npm test
~~~

命令依次执行类型检查、全部构建和 Node 测试。本轮 53 项自动检查全部通过；另有 6 项真实 VS Code 集成检查，单独执行，不计入 npm test 的 53 项。结果及限制见 [编码核查报告](VscMdr_原型编码核查报告_v0.1.md)。

| 分组 | 数量 | 实际检查 |
| --- | --- | --- |
| 核心 | 26 | 真实文件、后缀、BOM/CR、输入规模、路径及资源、安全渲染、代码复制、结构预算、线程终止与异常、产品文档只读哈希。 |
| 模拟扩展宿主 | 14 | 并发及失败重试、同名文档、旧快照、刷新版本、链接、复制、关闭释放、配置隔离和资源失败。 |
| 页面 DOM | 8 | 实际打包脚本、API 单次获取、消息、版本淘汰、状态、图片错误、跳转、阅读进度和拖放拒绝。 |
| Windows 启动脚本 | 5 | 实际解析器、无关程序拒绝、带空格路径与中文参数、环境清理、便携模式和目录拒绝；正向参数验证使用 C# 控制台替身。 |
| 真实扩展宿主，单独执行 | 6 | VS Code 1.148.0 / Node 24.22.1，页面 DOM 回执、只读标签、同文件复用、同名不同路径、源字节、关闭释放。 |

线程测试使用不可返回的工作线程验证终止，不只测试 Promise 超时回调。线程终止 API 的行为应以实际宿主版本继续验证。[Node Worker 文档](https://nodejs.org/api/worker_threads.html)

DOM 测试使用 linkedom，布局与主题观察器有替身，因此不能代替 Chromium 的视觉检查。启动参数测试使用带 VS Code 产品元数据的测试程序，只证明脚本传参和隔离。真实宿主检查另外启动独立 VS Code 测试窗口，收到页面渲染回执；图像视觉解码、鼠标交互、窗口焦点、主题可读性及真实系统剪贴板仍按下表人工验收。

真实宿主检查使用 [官方扩展测试入口](https://code.visualstudio.com/api/working-with-extensions/testing-extension)：在演示文档启动命令末尾增加 `-IntegrationTest`，脚本打印报告路径，测试结束自动关闭测试实例。现有成功记录在 [verification/vscode-integration.json](prototype/verification/vscode-integration.json)。当前机器的日常 VS Code 是便携形态，本轮只复制程序文件到独立测试位置，未复制 data；P0 启动器不会自行准备这类副本。

### 必须补做的实机检查

| 编号 | 操作 | 预期 |
| --- | --- | --- |
| P0M01 | 无参数启动。 | 进入专用起始页，无旧文档。 |
| P0M02 | 点击打开并选中真实 Markdown。 | 渲染该文件，路径与内容一致，没有源码过渡页。 |
| P0M03 | 选择当前实际目录中的产品总纲。 | 真实长文档可阅读，大纲来自该文档。 |
| P0M04 | 示例中的 ../ 中文空格图片。 | 图像显示，未要求打开工作区。 |
| P0M05 | 点击大纲、文首链接与关联文档。 | 当前章节及目标标签正确。 |
| P0M06 | 复制代码至外部程序。 | 原始缩进换行正确。 |
| P0M07 | 再次打开同文件与不同目录同名文件。 | 前者复用当前窗口标签，后者分别展示。 |
| P0M08 | 改动或删除文件再手动刷新。 | 最新内容或明确旧快照，其他操作仍可用。 |
| P0M09 | 在普通开发 VS Code 旁启动原型。 | 只使用原型专用数据与扩展目录。 |
| P0M10 | 断网后打开本地示例。 | 基础正文、高亮、图片与章节导航正常。 |
| P0M11 | 查看控制台与消息错误。 | 可信脚本和 CSS 实际加载，无 CSP 阻断正常资产。 |
| P0M12 | 更换工作台主题。 | 正文与代码颜色匹配，文字和高亮可读。 |

所有实机结果记录 Windows、VS Code 版本及提交、安装形态、文件规模、操作和证据。没有执行的项写未验证，不用自动检查覆盖代替。

## 十六 常见故障定位

| 现象 | 优先检查 | 修复方向 |
| --- | --- | --- |
| 找不到 VS Code。 | Code.exe 真实路径及安装渠道。 | 显式 CodePath；不静默转普通窗口。 |
| 找不到 dist/extension.cjs。 | 是否在 prototype 执行了构建。 | npm ci 后 npm run build。 |
| vscode 模块报错。 | 是否直接用 node 执行扩展入口。 | 扩展必须由 VS Code 宿主加载，只有核心测试直接用 Node。 |
| 页面只有起始提示。 | ready、nonce、main.js 路径和错误输出。 | 先验证可信骨架通信，再检查文件读取。 |
| 代码或 UI 无样式。 | 三个 CSS 文件、asWebviewUri 和 CSP。 | 修正资产打包，不开放任意网络样式。 |
| 文件能选但读取失败。 | 编码、权限、后缀、文件规模和普通文件类型。 | 显示准确限制，不创建替代文件。 |
| 上级目录图片不显示。 | URL 解析、文件头、大小和文件存在性。 | 检查源文件相对路径，不扩大 localResourceRoots。 |
| 文档中有标题却跳到按钮。 | DOM 标识是否加 vscmdr-heading 前缀。 | 保持语义锚点与界面 id 分离。 |
| 同窗口重开位置跳回。 | 是否错误重建了已存在会话。 | 已打开文件普通激活只 reveal。 |
| 刷新后内容仍旧。 | 当前 version、错误告警和实际源文件。 | 淘汰旧结果，错误保留旧快照但明确标注。 |
| 工作线程无法退出。 | terminate 是否实际等待，以及异常和退出事件。 | 保证一次结算、清理计时器和 abort 监听。 |

## 十七 交付清单

- [x] 原型工程与完整代码附录一致，可运行 docs:check 重查。
- [x] 精确依赖和 package-lock.json 齐全。
- [x] 类型检查、构建及 53 项自动检查通过。
- [x] 示例 Markdown、关联文档和本地 PNG 齐全。
- [x] 启动脚本、参数及隔离检查通过，支持手动提供 Code.exe。
- [ ] 源文档与图片不写回，原四份文档不因本任务改变。
- [ ] 人工检查结果如实记录，未执行项保持未验证。
- [ ] P0 与完整首版范围明确，必需功能没有被删除。
- [ ] 后续模块、接口、依赖次序和验收对应完整。

## 十八 P0 完整源码附录

以下 25 个文本文件直接取自随附工程。锁文件与二进制 PNG 随工程提供，不在附录展开；node_modules、dist、测试运行缓存和验证结果不作为源码展开。

本节由 `npm run docs:sync` 生成，使用 `npm run docs:check` 检查一致性。代码覆盖 P0 与验证工具；P1 至 P3 仍按第十三节实施。

### 文件 01

[package.json](prototype/package.json)

~~~~~~json
{
  "name": "vscmdr-prototype",
  "displayName": "VscMdr Prototype",
  "description": "Open local Markdown in a dedicated read-only view.",
  "version": "0.1.0",
  "publisher": "local-vscmdr",
  "private": true,
  "engines": {
    "vscode": "^1.90.0"
  },
  "main": "./dist/extension.cjs",
  "activationEvents": [
    "onStartupFinished",
    "onCustomEditor:vscmdr.reader"
  ],
  "categories": [
    "Other"
  ],
  "capabilities": {
    "untrustedWorkspaces": {
      "supported": true
    },
    "virtualWorkspaces": false
  },
  "contributes": {
    "commands": [
      {
        "command": "vscmdr.open",
        "title": "VscMdr: 打开 Markdown 文件"
      },
      {
        "command": "vscmdr.home",
        "title": "VscMdr: 阅读起始页"
      }
    ],
    "customEditors": [
      {
        "viewType": "vscmdr.reader",
        "displayName": "VscMdr 只读阅读",
        "selector": [
          {
            "filenamePattern": "*.[mM][dD]"
          },
          {
            "filenamePattern": "*.[mM][aA][rR][kK][dD][oO][wW][nN]"
          },
          {
            "filenamePattern": "*.[mM][kK][dD]"
          }
        ],
        "priority": "option"
      }
    ]
  },
  "scripts": {
    "typecheck": "tsc --noEmit",
    "docs:sync": "node scripts/sync-doc.mjs",
    "docs:check": "node scripts/sync-doc.mjs --check",
    "build": "npm run typecheck && node scripts/build.mjs",
    "test": "npm run build && node --test tests/core.test.cjs tests/extension.test.cjs tests/webview.test.cjs tests/startup.test.cjs"
  },
  "dependencies": {
    "highlight.js": "11.12.0",
    "image-size": "2.1.0",
    "markdown-it": "14.3.3"
  },
  "devDependencies": {
    "@types/markdown-it": "14.2.0",
    "@types/node": "20.19.43",
    "@types/vscode": "1.90.0",
    "esbuild": "0.28.2",
    "linkedom": "0.18.12",
    "typescript": "5.9.3"
  }
}
~~~~~~

### 文件 02

[tsconfig.json](prototype/tsconfig.json)

~~~~~~json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "Node16",
    "moduleResolution": "Node16",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["node", "vscode"]
  },
  "include": ["src/**/*.ts"]
}
~~~~~~

### 文件 03

[src/core.ts](prototype/src/core.ts)

~~~~~~typescript
export * from './files';
export * from './limits';
export * from './protocol';
export * from './worker-client';
~~~~~~

### 文件 04

[scripts/build.mjs](prototype/scripts/build.mjs)

~~~~~~javascript
import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';

await mkdir('dist/webview', { recursive: true });
await build({
  entryPoints: { extension: 'src/extension.ts', 'render-worker': 'src/render-worker.ts', core: 'src/core.ts' },
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  external: ['vscode'],
  sourcemap: true
});
await build({
  entryPoints: ['src/webview.ts'],
  outfile: 'dist/webview/main.js',
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2022'
});
await copyFile('media/reader.css', 'dist/webview/reader.css');
await copyFile('node_modules/highlight.js/styles/github-dark.css', 'dist/webview/code-dark.css');
await copyFile('node_modules/highlight.js/styles/github.css', 'dist/webview/code-light.css');
console.log('Built extension, worker and offline Webview assets.');
~~~~~~

### 文件 05

[src/protocol.ts](prototype/src/protocol.ts)

~~~~~~typescript
export interface Heading {
  id: string;
  text: string;
  level: number;
  line: number;
}

export interface ImageReference {
  id: number;
  href: string;
}

export interface RenderOutput {
  html: string;
  headings: Heading[];
  links: string[];
  images: ImageReference[];
  codeBlocks: string[];
}

export interface ReaderPayload extends RenderOutput {
  version: number;
  path: string;
  imageData: Record<string, string>;
  warnings: string[];
}

export type ClientMessage =
  | { type: 'ready' }
  | { type: 'open' }
  | { type: 'refresh' }
  | { type: 'rendered'; version: number }
  | { type: 'link'; version: number; index: number }
  | { type: 'copy'; version: number; index: number };

export function isClientMessage(value: unknown): value is ClientMessage {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (item.type === 'ready' || item.type === 'open' || item.type === 'refresh') return true;
  if (item.type === 'rendered') return Number.isSafeInteger(item.version) && Number(item.version) >= 1;
  return (item.type === 'link' || item.type === 'copy')
    && Number.isSafeInteger(item.version) && Number(item.version) >= 1
    && Number.isSafeInteger(item.index) && Number(item.index) >= 0;
}
~~~~~~

### 文件 06

[src/files.ts](prototype/src/files.ts)

~~~~~~typescript
import { open, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { imageSize } from 'image-size';
import { MAX_DOCUMENT_BYTES, MAX_IMAGE_BYTES, MAX_IMAGE_DIMENSION, MAX_IMAGE_PIXELS, MAX_LINE_LENGTH } from './limits';

const supported = new Set(['.md', '.markdown', '.mkd']);

function checkCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('已取消读取。');
}

export async function canonicalMarkdown(filePath: string): Promise<string> {
  const resolved = await realpath(filePath);
  if (!supported.has(path.extname(resolved).toLowerCase())) {
    throw new Error('请选择 .md、.markdown 或 .mkd 文件。');
  }
  const handle = await open(resolved, 'r');
  try {
    if (!(await handle.stat()).isFile()) throw new Error('请选择文件，不能打开文件夹。');
  } finally {
    await handle.close();
  }
  return resolved;
}

export async function readBounded(filePath: string, limit: number, signal?: AbortSignal): Promise<Buffer> {
  checkCancelled(signal);
  if (!Number.isSafeInteger(limit) || limit < 0) throw new Error('无效的读取上限。');
  const handle = await open(filePath, 'r');
  try {
    checkCancelled(signal);
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error('目标不是普通文件。');
    if (stat.size > limit) throw new Error('文件超过当前原型的读取上限。');
    const chunks: Buffer[] = [];
    let total = 0;
    while (true) {
      checkCancelled(signal);
      const buffer = Buffer.alloc(Math.min(65_536, limit + 1 - total));
      const result = await handle.read(buffer, 0, buffer.length, null);
      checkCancelled(signal);
      if (result.bytesRead === 0) return Buffer.concat(chunks, total);
      total += result.bytesRead;
      if (total > limit) throw new Error('文件读取过程中超过了原型上限。');
      chunks.push(buffer.subarray(0, result.bytesRead));
    }
  } finally {
    await handle.close();
  }
}

export async function readMarkdown(filePath: string, signal?: AbortSignal): Promise<string> {
  const bytes = await readBounded(filePath, MAX_DOCUMENT_BYTES, signal);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('此原型目前支持 UTF-8 文档，无法按 UTF-8 读取该文件。');
  }
  if (text.includes('\0')) throw new Error('文件包含二进制内容，无法作为 Markdown 阅读。');
  if (text.split(/\r\n?|\n/).some(line => line.length > MAX_LINE_LENGTH)) {
    throw new Error('文档存在超长单行，已停止原型渲染以保持响应。');
  }
  return text;
}

export type Reference =
  | { kind: 'file'; path: string; fragment?: string }
  | { kind: 'web'; href: string };

export function resolveReference(basePath: string, href: string): Reference {
  if (href.length > 8192) throw new Error('链接长度超过原型上限。');
  const url = new URL(href, pathToFileURL(basePath));
  if (url.protocol === 'http:' || url.protocol === 'https:') {
    return { kind: 'web', href: url.href };
  }
  if (url.protocol !== 'file:') throw new Error('不支持该链接协议。');
  const fragment = url.href.includes('#') ? decodeURIComponent(url.hash.slice(1)) : undefined;
  url.hash = '';
  url.search = '';
  return { kind: 'file', path: fileURLToPath(url), fragment };
}

function imageMime(bytes: Buffer): string | undefined {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  const start = bytes.subarray(0, 6).toString('ascii');
  if (start === 'GIF87a' || start === 'GIF89a') return 'image/gif';
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (bytes.length >= 2 && bytes[0] === 66 && bytes[1] === 77) return 'image/bmp';
  return undefined;
}

export function resolveImageReference(basePath: string, href: string): string {
  const reference = resolveReference(basePath, href);
  if (reference.kind !== 'file') throw new Error('原型仅加载本地图片。');
  const share = (filePath: string) => {
    const url = pathToFileURL(filePath);
    return url.hostname ? (url.hostname + '/' + url.pathname.split('/')[1]).toLowerCase() : undefined;
  };
  const targetShare = share(reference.path);
  if (targetShare && targetShare !== share(basePath)) {
    throw new Error('不自动读取其他网络共享的图片；请将资源放在文档所在共享中。');
  }
  return reference.path;
}

export interface LocalImage {
  data: string;
  bytes: number;
  pixels: number;
}

export async function loadLocalImage(basePath: string, href: string, signal?: AbortSignal): Promise<LocalImage> {
  checkCancelled(signal);
  const filePath = resolveImageReference(basePath, href);
  const resolved = await realpath(filePath);
  checkCancelled(signal);
  resolveImageReference(basePath, pathToFileURL(resolved).href);
  const bytes = await readBounded(resolved, MAX_IMAGE_BYTES, signal);
  const mime = imageMime(bytes);
  if (!mime) throw new Error('原型支持 PNG、JPEG、GIF、WebP 和 BMP 本地图片。');
  const { width, height } = imageSize(bytes);
  const pixels = width * height;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1
    || width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION || pixels > MAX_IMAGE_PIXELS) {
    throw new Error('图片尺寸或像素数量超过原型上限。');
  }
  return { data: 'data:' + mime + ';base64,' + bytes.toString('base64'), bytes: bytes.length, pixels };
}
~~~~~~

### 文件 07

[src/render-worker.ts](prototype/src/render-worker.ts)

~~~~~~typescript
import { parentPort, workerData } from 'node:worker_threads';
import MarkdownIt from 'markdown-it';
import hljs from 'highlight.js/lib/common';
import type { Heading, RenderOutput } from './protocol';
import { MAX_HEADINGS, MAX_HTML_LENGTH, MAX_IMAGE_REFERENCES, MAX_RENDER_TOKENS } from './limits';

if (!parentPort) throw new Error('Render worker must run in a worker thread.');

try {
  const input = workerData as { markdown: string };
  const md = new MarkdownIt({ html: false, linkify: true, breaks: false, typographer: false });
  const escape = md.utils.escapeHtml;
  const output: RenderOutput = { html: '', headings: [], links: [], images: [], codeBlocks: [] };
  const usedIds = new Set<string>();
  const tokens = md.parse(input.markdown, {});
  if (tokens.length > MAX_RENDER_TOKENS) throw new Error('文档结构节点数量超过原型上限。');
  let tokenCount = 0;
  const pending = [...tokens];
  while (pending.length) {
    const token = pending.pop()!;
    if (++tokenCount > MAX_RENDER_TOKENS) throw new Error('文档结构节点数量超过原型上限。');
    if (token.children) {
      if (tokenCount + pending.length + token.children.length > MAX_RENDER_TOKENS) {
        throw new Error('文档结构节点数量超过原型上限。');
      }
      for (const child of token.children) pending.push(child);
    }
  }

  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.type !== 'heading_open') continue;
    const inline = tokens[index + 1];
    const text = (inline?.children ?? []).map(child => {
      if (child.type === 'text' || child.type === 'code_inline') return child.content;
      if (child.type === 'image') return child.content;
      if (child.type === 'softbreak' || child.type === 'hardbreak') return ' ';
      return '';
    }).join('');
    const base = text.trim().toLowerCase().replace(/[^\p{L}\p{N}_\-\s]/gu, '').replace(/\s+/g, '-') || 'section';
    let id = base;
    for (let suffix = 1; usedIds.has(id); suffix++) id = base + '-' + suffix;
    usedIds.add(id);
    token.attrSet('id', 'vscmdr-heading-' + id);
    token.attrSet('data-reader-heading', '');
    output.headings.push({ id, text, level: Number(token.tag.slice(1)), line: token.map?.[0] ?? 0 } satisfies Heading);
    if (output.headings.length > MAX_HEADINGS) throw new Error('标题数量超过当前原型上限。');
  }

  md.renderer.rules.image = (items, index) => {
    const token = items[index];
    const id = output.images.length;
    if (id >= MAX_IMAGE_REFERENCES) return '<span class="resource-error">图片数量超过原型上限</span>';
    output.images.push({ id, href: token.attrGet('src') ?? '' });
    return '<img data-resource-id="' + id + '" alt="' + escape(token.content) + '" loading="lazy">';
  };
  md.renderer.rules.link_open = (items, index) => {
    const id = output.links.push(items[index].attrGet('href') ?? '') - 1;
    return '<a href="#" data-link-id="' + id + '">';
  };
  const codeBlock = (content: string, language = '') => {
    const id = output.codeBlocks.push(content) - 1;
    let code = escape(content);
    if (language && content.length <= 32_768 && hljs.getLanguage(language)) {
      try { code = hljs.highlight(content, { language, ignoreIllegals: true }).value; }
      catch { /* Keep the escaped code if a language highlighter fails. */ }
    }
    return '<div class="code-block"><button type="button" data-copy-id="' + id
      + '">复制代码</button><pre><code class="hljs">' + code + '</code></pre></div>\n';
  };
  md.renderer.rules.fence = (items, index) => codeBlock(items[index].content, items[index].info.trim().split(/\s+/)[0]);
  md.renderer.rules.code_block = (items, index) => codeBlock(items[index].content);
  output.html = md.renderer.render(tokens, md.options, {});
  if (output.html.length > MAX_HTML_LENGTH) throw new Error('渲染结果超过当前原型上限。');
  parentPort.postMessage({ ok: true, value: output });
} catch (error) {
  parentPort.postMessage({ ok: false, error: error instanceof Error ? error.message : '渲染失败。' });
}
~~~~~~

### 文件 08

[src/worker-client.ts](prototype/src/worker-client.ts)

~~~~~~typescript
import { Worker } from 'node:worker_threads';
import type { RenderOutput } from './protocol';
import { MAX_DOCUMENT_BYTES } from './limits';

export function renderMarkdown(
  workerPath: string,
  markdown: string,
  signal?: AbortSignal,
  timeoutMs = 3000
): Promise<RenderOutput> {
  return new Promise((resolve, reject) => {
    if (typeof markdown !== 'string' || Buffer.byteLength(markdown, 'utf8') > MAX_DOCUMENT_BYTES) {
      reject(new Error('渲染输入超过原型上限或类型无效。'));
      return;
    }
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      reject(new Error('无效的渲染超时。'));
      return;
    }
    if (signal?.aborted) {
      reject(new Error('已取消渲染。'));
      return;
    }
    const worker = new Worker(workerPath, {
      workerData: { markdown },
      resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 16 }
    });
    let settled = false;
    const finish = (error?: Error, value?: RenderOutput) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      void worker.terminate().then(() => {
        if (error) reject(error);
        else resolve(value!);
      }, terminationError => reject(terminationError));
    };
    const cancel = () => finish(new Error('已取消渲染。'));
    const timer = setTimeout(() => finish(new Error('渲染超时，工作线程已停止。')), timeoutMs);
    signal?.addEventListener('abort', cancel, { once: true });
    worker.once('message', (message: { ok?: boolean; value?: RenderOutput; error?: string } | null) => {
      if (message?.ok && message.value && typeof message.value.html === 'string'
        && ['headings', 'links', 'images', 'codeBlocks'].every(key => Array.isArray(message.value![key as keyof RenderOutput]))) {
        finish(undefined, message.value);
      } else finish(new Error(typeof message?.error === 'string' ? message.error : '无法渲染文档：线程返回数据无效。'));
    });
    worker.once('error', error => finish(error));
    worker.once('exit', code => {
      if (!settled) finish(new Error('渲染线程提前退出：' + code));
    });
  });
}
~~~~~~

### 文件 09

[src/shell.ts](prototype/src/shell.ts)

~~~~~~typescript
import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';

export function createShell(webview: vscode.Webview, extensionUri: vscode.Uri, home: boolean): { html: string; token: string } {
  const token = randomBytes(24).toString('hex');
  const base = vscode.Uri.joinPath(extensionUri, 'dist', 'webview');
  const asset = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(base, name)).toString();
  const csp = [
    "default-src 'none'",
    'img-src data:',
    'style-src ' + webview.cspSource,
    "script-src 'nonce-" + token + "'",
    "connect-src 'none'",
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'"
  ].join('; ');
  return {
    token,
    html: '<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8">'
      + '<meta name="viewport" content="width=device-width,initial-scale=1">'
      + '<meta http-equiv="Content-Security-Policy" content="' + csp + '">'
      + '<link rel="stylesheet" href="' + asset('reader.css') + '">'
      + '<link id="code-light" rel="stylesheet" href="' + asset('code-light.css') + '">'
      + '<link id="code-dark" rel="stylesheet" href="' + asset('code-dark.css') + '">'
      + '<title>VscMdr</title></head><body data-home="' + home + '" data-token="' + token + '">'
      + '<header><strong>VscMdr</strong><button id="open" type="button">打开 Markdown</button>'
      + '<button id="refresh" type="button">刷新</button><span id="state" role="status">只读阅读</span></header>'
      + '<div id="notice" role="status" hidden></div>'
      + '<main><aside aria-label="标题大纲"><h2>文档大纲</h2><nav id="outline"></nav></aside>'
      + '<article id="document" tabindex="0" aria-label="Markdown 正文">'
      + '<div class="welcome"><h1>打开本地 Markdown 文档</h1>'
      + '<p>点击“打开 Markdown”，选择文件后显示只读正文。</p>'
      + '<p>支持 .md、.markdown、.mkd，以及 UTF-8 编码。</p></div></article></main>'
      + '<footer><span>只读</span><span id="path">尚未打开文档</span><span id="copy-state" role="status"></span><span id="progress"></span></footer>'
      + '<script nonce="' + token + '" src="' + asset('main.js') + '"></script></body></html>'
  };
}
~~~~~~

### 文件 10

[src/extension.ts](prototype/src/extension.ts)

~~~~~~typescript
import * as vscode from 'vscode';
import path from 'node:path';
import { canonicalMarkdown, loadLocalImage, readMarkdown, resolveReference } from './files';
import { MAX_IMAGE_TOTAL_BYTES, MAX_IMAGE_TOTAL_PIXELS } from './limits';
import { isClientMessage, type ReaderPayload } from './protocol';
import { createShell } from './shell';
import { renderMarkdown } from './worker-client';

interface ReaderDocument extends vscode.CustomDocument {
  canonicalPath: string;
}

interface Session {
  panel: vscode.WebviewPanel;
  filePath: string;
  token: string;
  version: number;
  ready: boolean;
  disposed: boolean;
  lastNavigationRequest: number;
  fragment?: string;
  payload?: ReaderPayload;
  controller?: AbortController;
  failure?: { version: number; message: string };
  renderedVersion?: number;
}

class ReaderProvider implements vscode.CustomReadonlyEditorProvider<ReaderDocument>, vscode.Disposable {
  private readonly readers = new Map<string, Session>();
  private readonly opening = new Map<string, Promise<void>>();
  private requestSequence = 0;
  private disposed = false;
  private home?: vscode.WebviewPanel;
  private readonly log = vscode.window.createOutputChannel('VscMdr');

  constructor(private readonly context: vscode.ExtensionContext) {}

  private report(error: unknown): void {
    const message = error instanceof Error ? error.message : '无法打开文档。';
    this.log.appendLine(message);
    void vscode.window.showErrorMessage('VscMdr：' + message);
  }

  async choose(): Promise<void> {
    const files = await vscode.window.showOpenDialog({
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: true,
      filters: { Markdown: ['md', 'markdown', 'mkd'] },
      title: '选择要阅读的 Markdown 文件'
    });
    for (const file of files ?? []) {
      try { await this.open(file); } catch (error) { this.report(error); }
    }
  }

  async open(uri: vscode.Uri, fragment?: string): Promise<void> {
    const requestId = ++this.requestSequence;
    if (uri.scheme !== 'file') throw new Error('原型仅打开本地文件。');
    const knownPath = path.resolve(uri.fsPath);
    const filePath = this.readers.has(knownPath) ? knownPath : await canonicalMarkdown(uri.fsPath);
    if (this.disposed) return;
    if (!this.readers.has(filePath)) {
      let operation = this.opening.get(filePath);
      if (!operation) {
        operation = Promise.resolve().then(async () => {
          if (!this.disposed) {
            await vscode.commands.executeCommand('vscode.openWith', vscode.Uri.file(filePath), 'vscmdr.reader', { preview: false });
          }
        });
        this.opening.set(filePath, operation);
      }
      try { await operation; }
      finally { if (this.opening.get(filePath) === operation) this.opening.delete(filePath); }
    }
    const session = this.readers.get(filePath);
    if (!session || session.disposed || this.disposed) return;
    session.panel.reveal(undefined, false);
    this.navigate(session, fragment, requestId);
  }

  private navigate(session: Session, fragment: string | undefined, requestId: number): void {
    if (fragment !== undefined && requestId > session.lastNavigationRequest) {
      session.lastNavigationRequest = requestId;
      session.fragment = fragment;
      this.jump(session);
    }
  }

  async openCustomDocument(uri: vscode.Uri): Promise<ReaderDocument> {
    if (uri.scheme !== 'file') throw new Error('原型仅打开本地文件。');
    const canonicalPath = await canonicalMarkdown(uri.fsPath);
    return { uri, canonicalPath, dispose() {} };
  }

  async resolveCustomEditor(document: ReaderDocument, panel: vscode.WebviewPanel): Promise<void> {
    if (this.disposed) { panel.dispose(); return; }
    const existing = this.readers.get(document.canonicalPath);
    if (existing) {
      existing.panel.reveal(undefined, false);
      panel.dispose();
      return;
    }
    panel.webview.options = {
      enableScripts: true,
      enableCommandUris: false,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview')]
    };
    const shell = createShell(panel.webview, this.context.extensionUri, false);
    const session: Session = {
      panel, filePath: document.canonicalPath, token: shell.token,
      version: 0, ready: false, disposed: false, lastNavigationRequest: 0
    };
    this.readers.set(document.canonicalPath, session);
    panel.webview.onDidReceiveMessage(value => { void this.onMessage(session, value); });
    panel.onDidDispose(() => {
      session.disposed = true;
      session.controller?.abort();
      if (this.readers.get(session.filePath) === session) this.readers.delete(session.filePath);
    });
    panel.webview.html = shell.html;
  }

  private async onMessage(session: Session, value: unknown): Promise<void> {
    if (!isClientMessage(value) || (value as { token?: unknown }).token !== session.token || session.disposed || this.disposed) return;
    try {
      if (value.type === 'ready') {
        if (session.ready) {
          if (session.payload) {
            await this.post(session, { type: 'render', payload: session.payload });
            this.jump(session);
          }
          if (session.failure) {
            await this.post(session, { type: 'error', ...session.failure, stale: Boolean(session.payload) });
          } else if (session.version > (session.payload?.version ?? 0)) {
            await this.post(session, { type: 'loading', version: session.version, path: session.filePath });
          }
          return;
        }
        session.ready = true;
        await this.refresh(session);
      } else if (value.type === 'open') {
        await this.choose();
      } else if (value.type === 'refresh') {
        await this.refresh(session);
      } else {
        const payload = session.payload;
        if (!payload || value.version !== payload.version) return;
        if (value.type === 'rendered') {
          session.renderedVersion = value.version;
        } else if (value.type === 'copy') {
          const code = payload.codeBlocks[value.index];
          if (typeof code === 'string') {
            await vscode.env.clipboard.writeText(code);
            await this.post(session, { type: 'copied', version: payload.version });
          }
        } else {
          const href = payload.links[value.index];
          if (typeof href !== 'string') return;
          const reference = resolveReference(session.filePath, href);
          if (reference.kind === 'web') await vscode.env.openExternal(vscode.Uri.parse(reference.href));
          else if (reference.path === session.filePath) {
            this.navigate(session, reference.fragment, ++this.requestSequence);
          } else await this.open(vscode.Uri.file(reference.path), reference.fragment);
        }
      }
    } catch (error) {
      this.report(error);
    }
  }

  diagnostics(): Array<{ path: string; contentVersion: number; renderedVersion: number; headings: number; images: number; loadedResources: number; codeBlocks: number }> {
    return [...this.readers.values()].map(session => ({
      path: session.filePath,
      contentVersion: session.payload?.version ?? 0,
      renderedVersion: session.renderedVersion ?? 0,
      headings: session.payload?.headings.length ?? 0,
      images: session.payload?.images.length ?? 0,
      loadedResources: Object.keys(session.payload?.imageData ?? {}).length,
      codeBlocks: session.payload?.codeBlocks.length ?? 0
    }));
  }

  private async post(session: Session, message: Record<string, unknown>): Promise<boolean> {
    if (session.disposed || this.disposed) return false;
    try { return await session.panel.webview.postMessage({ ...message, token: session.token }); }
    catch (error) {
      if (!session.disposed) this.log.appendLine('页面消息发送失败：' + String(error));
      return false;
    }
  }

  private jump(session: Session): void {
    if (!session.payload || session.fragment === undefined || !session.ready) return;
    void this.post(session, { type: 'jump', version: session.payload.version, id: session.fragment });
    session.fragment = undefined;
  }

  private async refresh(session: Session): Promise<void> {
    session.controller?.abort();
    const controller = new AbortController();
    session.controller = controller;
    const version = ++session.version;
    session.failure = undefined;
    void this.post(session, { type: 'loading', version, path: session.filePath });
    try {
      const markdown = await readMarkdown(session.filePath, controller.signal);
      if (session.disposed || controller.signal.aborted) return;
      const output = await renderMarkdown(
        path.join(this.context.extensionPath, 'dist', 'render-worker.cjs'), markdown, controller.signal
      );
      const imageData: Record<string, string> = {};
      const warnings: string[] = [];
      let imageBytes = 0;
      let imagePixels = 0;
      for (const image of output.images) {
        if (session.disposed || controller.signal.aborted) return;
        try {
          const resource = await loadLocalImage(session.filePath, image.href, controller.signal);
          if (imageBytes + resource.bytes > MAX_IMAGE_TOTAL_BYTES) throw new Error('图片总量超过原型上限。');
          if (imagePixels + resource.pixels > MAX_IMAGE_TOTAL_PIXELS) throw new Error('图片总像素数量超过原型上限。');
          imageBytes += resource.bytes;
          imagePixels += resource.pixels;
          imageData[String(image.id)] = resource.data;
        } catch (error) {
          if (controller.signal.aborted) return;
          const reason = error instanceof Error ? error.message : '请检查格式、大小和路径。';
          warnings.push('图片未加载：' + reason.slice(0, 256));
        }
      }
      if (session.disposed || controller.signal.aborted || version !== session.version) return;
      session.payload = {
        ...output, version, path: session.filePath, imageData, warnings: [...new Set(warnings)]
      };
      await this.post(session, { type: 'render', payload: session.payload });
      this.jump(session);
    } catch (error) {
      if (session.disposed || controller.signal.aborted || version !== session.version) return;
      const message = error instanceof Error ? error.message : '无法读取文档。';
      session.failure = { version, message };
      this.log.appendLine(message);
      await this.post(session, { type: 'error', version, message, stale: Boolean(session.payload) });
    }
  }

  showHome(): void {
    if (this.disposed) return;
    if (this.home) { this.home.reveal(); return; }
    const panel = vscode.window.createWebviewPanel('vscmdr.home', 'VscMdr 起始页', vscode.ViewColumn.One, {
      enableScripts: true,
      enableCommandUris: false,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview')]
    });
    this.home = panel;
    const shell = createShell(panel.webview, this.context.extensionUri, true);
    panel.webview.onDidReceiveMessage(value => {
      if (isClientMessage(value) && value.type === 'open' && (value as { token?: unknown }).token === shell.token) {
        void this.choose().catch(error => this.report(error));
      }
    });
    panel.onDidDispose(() => { if (this.home === panel) this.home = undefined; });
    panel.webview.html = shell.html;
  }

  dispose(): void {
    this.disposed = true;
    for (const session of this.readers.values()) session.panel.dispose();
    this.home?.dispose();
    this.log.dispose();
  }
}

function isPrototypeSession(context: vscode.ExtensionContext): boolean {
  const sessionRoot = process.env.VSCMDR_P0_SESSION;
  if (process.env.VSCMDR_P0 !== '1' || !sessionRoot || !path.isAbsolute(sessionRoot)) return false;
  const expected = path.join(sessionRoot, 'user-data', 'User', 'globalStorage');
  const relative = path.relative(expected, context.globalStorageUri.fsPath);
  return Boolean(relative) && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

export async function activate(context: vscode.ExtensionContext): Promise<{ readers: () => ReturnType<ReaderProvider['diagnostics']> } | undefined> {
  const reader = new ReaderProvider(context);
  context.subscriptions.push(
    reader,
    vscode.window.registerCustomEditorProvider('vscmdr.reader', reader, {
      supportsMultipleEditorsPerDocument: false,
      webviewOptions: { retainContextWhenHidden: true }
    }),
    vscode.commands.registerCommand('vscmdr.open', (uri?: vscode.Uri) => uri ? reader.open(uri) : reader.choose()),
    vscode.commands.registerCommand('vscmdr.home', () => reader.showHome())
  );
  const prototypeSession = isPrototypeSession(context);
  if (prototypeSession) {
    try {
      const extensionSettings = vscode.workspace.getConfiguration('extensions');
      const defaultValue = extensionSettings.inspect<unknown>('autoUpdate')?.defaultValue;
      await extensionSettings.update(
        'autoUpdate', typeof defaultValue === 'string' ? 'off' : false, vscode.ConfigurationTarget.Global
      );
    } catch (error) {
      void vscode.window.showWarningMessage('VscMdr：无法设置专用环境的扩展更新策略：' + String(error));
    }
  }
  if (prototypeSession && !vscode.workspace.workspaceFolders) {
    const startupId = process.env.VSCMDR_P0_SESSION;
    if (!startupId || context.globalState.get<string>('consumedStartupId') !== startupId) {
      if (startupId) await context.globalState.update('consumedStartupId', startupId);
      const file = process.env.VSCMDR_P0_FILE;
      if (file) {
        void reader.open(vscode.Uri.file(file)).catch(error => {
          reader.showHome();
          void vscode.window.showErrorMessage(error instanceof Error ? error.message : '无法打开文件。');
        });
      } else reader.showHome();
    }
  }
  if (process.env.VSCMDR_INTEGRATION === '1' && context.extensionMode !== vscode.ExtensionMode.Production) {
    return { readers: () => reader.diagnostics() };
  }
}
~~~~~~

### 文件 11

[src/webview.ts](prototype/src/webview.ts)

~~~~~~typescript
import type { ClientMessage, ReaderPayload } from './protocol';

declare function acquireVsCodeApi(): { postMessage(value: unknown): void };

const api = acquireVsCodeApi();
const token = document.body.dataset.token!;
const home = document.body.dataset.home === 'true';
function required<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error('Missing UI element: ' + id);
  return node as T;
}
const body = required<HTMLElement>('document');
const outline = required<HTMLElement>('outline');
const notice = required<HTMLElement>('notice');
const state = required<HTMLElement>('state');
let current: ReaderPayload | undefined;
let scheduled = false;
let latestRequest = 0;
let copyTimer: ReturnType<typeof setTimeout> | undefined;

function syncCodeTheme(): void {
  const dark = document.body.classList.contains('vscode-dark')
    || document.body.classList.contains('vscode-high-contrast');
  required<HTMLLinkElement>('code-light').disabled = dark;
  required<HTMLLinkElement>('code-dark').disabled = !dark;
}
syncCodeTheme();
new MutationObserver(syncCodeTheme).observe(document.body, { attributes: true, attributeFilter: ['class'] });

function send(message: ClientMessage): void { api.postMessage({ ...message, token }); }
function announce(message: string): void {
  notice.hidden = !message;
  notice.textContent = message;
}
function updateProgress(): void {
  scheduled = false;
  const total = body.scrollHeight - body.clientHeight;
  required('progress').textContent = current ? Math.round(total > 0 ? body.scrollTop / total * 100 : 100) + '%' : '';
  if (!current) return;
  let active = current.headings[0]?.id;
  const top = body.getBoundingClientRect().top + 24;
  for (const heading of current.headings) {
    const target = document.getElementById('vscmdr-heading-' + heading.id);
    if (target && target.getBoundingClientRect().top <= top) active = heading.id;
  }
  for (const button of outline.querySelectorAll<HTMLButtonElement>('button[data-heading]')) {
    if (button.dataset.heading === active) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
}
function jump(id: string): void {
  if (!current) return;
  if (!id) { body.scrollTop = 0; updateProgress(); return; }
  if (!current.headings.some(heading => heading.id === id)) {
    announce('目标章节未找到，文档仍可继续阅读。');
    return;
  }
  document.getElementById('vscmdr-heading-' + id)?.scrollIntoView({ block: 'start' });
  updateProgress();
}
function render(payload: ReaderPayload): void {
  if (!payload || !Number.isSafeInteger(payload.version) || payload.version < 1
    || payload.version < latestRequest || payload.version < (current?.version ?? 0)) return;
  latestRequest = payload.version;
  const sameFile = current?.path === payload.path;
  const previous = sameFile ? body.scrollTop / Math.max(1, body.scrollHeight - body.clientHeight) : 0;
  current = payload;
  clearTimeout(copyTimer);
  required('copy-state').textContent = '';
  body.innerHTML = payload.html || '<p class="empty">文档为空。</p>';
  const missingImage = (image: HTMLImageElement) => {
    const missing = document.createElement('span');
    missing.className = 'resource-error';
    missing.textContent = '图片未加载：' + (image.alt || '未命名图片');
    image.replaceWith(missing);
    requestAnimationFrame(() => { if (current === payload) updateProgress(); });
  };
  for (const image of body.querySelectorAll<HTMLImageElement>('img[data-resource-id]')) {
    const data = payload.imageData[image.dataset.resourceId!];
    if (data) {
      image.addEventListener('error', () => missingImage(image), { once: true });
      image.src = data;
    }
    else missingImage(image);
  }
  const list = document.createElement('ol');
  for (const heading of payload.headings) {
    const item = document.createElement('li');
    item.className = 'level-' + heading.level;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.heading = heading.id;
    button.textContent = heading.text || '未命名标题';
    button.title = heading.text;
    item.append(button);
    list.append(item);
  }
  outline.replaceChildren(list);
  if (!payload.headings.length) outline.textContent = '本文没有标题';
  required('path').textContent = payload.path;
  required('path').title = payload.path;
  state.textContent = '只读 · UTF-8';
  announce(payload.warnings.join(' '));
  requestAnimationFrame(() => {
    if (current !== payload) return;
    body.scrollTop = previous * Math.max(0, body.scrollHeight - body.clientHeight);
    updateProgress();
    send({ type: 'rendered', version: payload.version });
  });
}

required('open').addEventListener('click', () => send({ type: 'open' }));
required('refresh').hidden = home;
required('refresh').addEventListener('click', () => send({ type: 'refresh' }));
outline.addEventListener('click', event => {
  const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button[data-heading]') : null;
  if (target) jump(target.dataset.heading!);
});
body.addEventListener('click', event => {
  if (!current || !(event.target instanceof Element)) return;
  const link = event.target.closest<HTMLAnchorElement>('a[data-link-id]');
  const copy = event.target.closest<HTMLButtonElement>('button[data-copy-id]');
  if (link) {
    event.preventDefault();
    send({ type: 'link', version: current.version, index: Number(link.dataset.linkId) });
  } else if (copy) {
    send({ type: 'copy', version: current.version, index: Number(copy.dataset.copyId) });
  }
});
for (const type of ['dragover', 'drop']) {
  document.addEventListener(type, event => {
    event.preventDefault();
    if (type === 'drop') announce('请使用“打开 Markdown”选择文件。拖入文件将在后续阶段接入。');
  });
}
body.addEventListener('scroll', () => {
  if (!scheduled) { scheduled = true; requestAnimationFrame(updateProgress); }
}, { passive: true });
body.addEventListener('load', updateProgress, true);
window.addEventListener('resize', updateProgress);
window.addEventListener('message', (event: MessageEvent) => {
  const message = event.data;
  if (!message || message.token !== token) return;
  if (message.type === 'render') render(message.payload as ReaderPayload);
  else if (message.type === 'loading') {
    if (!Number.isSafeInteger(message.version) || message.version < latestRequest) return;
    latestRequest = message.version;
    state.textContent = '正在读取…';
    if (typeof message.path === 'string') {
      required('path').textContent = message.path;
      required('path').title = message.path;
    }
    if (!current) body.textContent = '正在读取 Markdown 文档…';
  }
  else if (message.type === 'error') {
    if (!Number.isSafeInteger(message.version) || message.version < latestRequest) return;
    latestRequest = message.version;
    state.textContent = message.stale ? '只读 · 旧快照' : '无法读取';
    announce((message.stale ? '当前显示为旧快照。' : '') + String(message.message));
    if (!current) body.textContent = '无法显示文档，请重试刷新或选择其他 Markdown 文件。';
  } else if (message.type === 'jump' && current?.version === message.version) {
    requestAnimationFrame(() => { if (current?.version === message.version) jump(String(message.id)); });
  } else if (message.type === 'copied' && current?.version === message.version) {
    clearTimeout(copyTimer);
    required('copy-state').textContent = '代码已复制';
    copyTimer = setTimeout(() => { required('copy-state').textContent = ''; }, 2000);
  }
});
if (home) outline.textContent = '打开文档后显示标题';
else send({ type: 'ready' });
~~~~~~

### 文件 12

[media/reader.css](prototype/media/reader.css)

~~~~~~css
:root {
  color-scheme: light dark;
  --surface: var(--vscode-editor-background, #fff);
  --text: var(--vscode-editor-foreground, #24292f);
  --line: var(--vscode-panel-border, #d0d7de);
  --muted: var(--vscode-descriptionForeground, #57606a);
  --accent: var(--vscode-textLink-foreground, #0969da);
}
* { box-sizing: border-box; }
body { margin: 0; color: var(--text); background: var(--surface); font-family: var(--vscode-font-family, system-ui); height: 100vh; display: flex; flex-direction: column; }
[hidden] { display: none !important; }
header { display: flex; align-items: center; gap: 12px; padding: 12px 20px; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
header strong { font-size: 18px; margin-right: 10px; }
button { font: inherit; cursor: pointer; }
header button { padding: 7px 12px; border: 1px solid var(--line); border-radius: 5px; color: var(--text); background: var(--surface); }
button:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
#state { margin-left: auto; color: var(--muted); }
#notice { padding: 10px 20px; background: var(--vscode-inputValidation-warningBackground, #fff4ce); border-bottom: 1px solid var(--line); }
main { display: grid; grid-template-columns: 240px minmax(0, 1fr); flex: 1; min-height: 0; }
aside { overflow: auto; border-right: 1px solid var(--line); padding: 16px 10px; }
aside h2 { margin: 0 10px 16px; font-size: 13px; color: var(--muted); }
#outline { font-size: 13px; }
#outline ol { padding: 0; margin: 0; list-style: none; }
#outline button { text-align: left; width: 100%; border: 0; border-radius: 4px; padding: 6px 10px; background: transparent; color: var(--text); overflow-wrap: anywhere; }
#outline button:hover, #outline button[aria-current] { background: var(--vscode-list-hoverBackground, #eaeef2); color: var(--accent); }
.level-2 { padding-left: 12px; } .level-3 { padding-left: 24px; }
.level-4 { padding-left: 36px; } .level-5 { padding-left: 48px; } .level-6 { padding-left: 60px; }
article { overflow: auto; padding: 24px clamp(20px, 5vw, 72px) 80px; font-size: 16px; line-height: 1.75; overflow-wrap: anywhere; }
article > * { max-width: 980px; margin-left: auto; margin-right: auto; }
article h1, article h2, article h3 { line-height: 1.35; margin-top: 1.4em; }
article h1, article h2 { padding-bottom: .3em; border-bottom: 1px solid var(--line); }
article h1 { font-size: 2em; }
article h2 { font-size: 1.5em; }
article a { color: var(--accent); text-decoration: none; }
article a:hover { text-decoration: underline; }
article img { max-width: 100%; height: auto; }
article table { display: block; overflow-x: auto; border-collapse: collapse; }
article th, article td { border: 1px solid var(--line); padding: 6px 13px; }
article blockquote { border-left: 4px solid var(--line); padding-left: 16px; color: var(--muted); }
article code { font-family: var(--vscode-editor-font-family, Consolas, monospace); font-size: .9em; }
article :not(pre) > code { background: var(--vscode-textCodeBlock-background, #8882); padding: 2px 5px; border-radius: 3px; }
.code-block { position: relative; margin-block: 18px; }
.code-block button { position: absolute; right: 6px; top: 6px; border: 1px solid var(--line); border-radius: 4px; background: var(--surface); color: var(--text); padding: 3px 8px; font-size: 12px; }
article pre { overflow-x: auto; padding: 40px 16px 16px; background: var(--vscode-textCodeBlock-background, #8882); border-radius: 6px; white-space: pre; }
article pre code.hljs { background: transparent; padding: 0; }
.resource-error { display: inline-block; border: 1px dashed var(--line); color: var(--muted); padding: 8px; }
footer { border-top: 1px solid var(--line); padding: 6px 16px; display: flex; gap: 16px; font-size: 12px; color: var(--muted); }
#path { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.welcome { padding-block: 40px; }
.welcome h1 { border: 0; }
body[data-home="true"] main { grid-template-columns: minmax(0, 1fr); }
body[data-home="true"] aside { display: none; }
@media (max-width: 650px) { main { grid-template-columns: 170px minmax(0, 1fr); } article { padding-inline: 16px; } header { gap: 8px; } }
~~~~~~

### 文件 13

[scripts/start.ps1](prototype/scripts/start.ps1)

~~~~~~powershell
[CmdletBinding()]
param(
    [string]$CodePath,
    [string]$FilePath,
    [switch]$IntegrationTest
)
$ErrorActionPreference = 'Stop'
$vscProjectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if (-not (Test-Path -LiteralPath (Join-Path $vscProjectRoot 'dist\extension.cjs'))) {
    throw 'Build the prototype first: npm ci, then npm run build.'
}
if (-not $CodePath) {
    $vscCandidates = @(
        (Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\Code.exe'),
        (Join-Path $env:ProgramFiles 'Microsoft VS Code\Code.exe')
    )
    $vscCommand = Get-Command code.cmd -ErrorAction SilentlyContinue
    if ($vscCommand) {
        $vscCandidates += Join-Path (Split-Path (Split-Path $vscCommand.Source -Parent) -Parent) 'Code.exe'
    }
    $CodePath = $vscCandidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
}
if (-not $CodePath) { throw 'VS Code not found. Supply -CodePath with the full path to Code.exe.' }
$vscExe = (Resolve-Path -LiteralPath $CodePath).Path
if ([IO.Path]::GetExtension($vscExe) -ne '.exe') { throw '-CodePath must point to a VS Code executable.' }
$vscProduct = (Get-Item -LiteralPath $vscExe).VersionInfo
if ($vscProduct.ProductName -notmatch 'Visual Studio Code') { throw 'The selected executable is not a Microsoft VS Code installation.' }
if ($vscProduct.ProductVersion -notmatch '^(\d+\.\d+\.\d+)') { throw 'Cannot determine the VS Code version.' }
$vscVersion = [version]$Matches[1]
if ($vscVersion -lt [version]'1.90.0') { throw 'This prototype requires VS Code 1.90.0 or newer.' }
if (Test-Path -LiteralPath (Join-Path (Split-Path $vscExe -Parent) 'data') -PathType Container) {
    throw 'Portable VS Code data overrides the isolation arguments. Use a separate VS Code installation without an adjacent data folder.'
}
if ($FilePath) {
    $vscSource = Get-Item -LiteralPath $FilePath
    if ($vscSource.PSIsContainer -or @('.md', '.markdown', '.mkd') -notcontains $vscSource.Extension.ToLowerInvariant()) {
        throw '-FilePath must point to an existing .md, .markdown or .mkd file.'
    }
    $FilePath = $vscSource.FullName
}

$vscStateRoot = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'VscMdr\prototype'
$vscSessionRoot = Join-Path $vscStateRoot ('session-' + [Guid]::NewGuid().ToString('N'))
$vscUserData = Join-Path $vscSessionRoot 'user-data'
$vscUserSettings = Join-Path $vscUserData 'User'
$vscExtensionRoot = Join-Path $vscStateRoot 'extensions'
New-Item -ItemType Directory -Path $vscUserSettings -Force | Out-Null
New-Item -ItemType Directory -Path $vscExtensionRoot -Force | Out-Null
$vscSettings = [ordered]@{
    'files.autoSave' = 'off'
    'files.hotExit' = 'off'
    'window.restoreWindows' = 'none'
    'workbench.startupEditor' = 'none'
    'workbench.editor.enablePreview' = $false
    'workbench.editor.enablePreviewFromQuickOpen' = $false
    'workbench.activityBar.location' = 'hidden'
    'telemetry.telemetryLevel' = 'off'
    'update.mode' = 'none'
    'extensions.autoUpdate' = $false
    'extensions.autoCheckUpdates' = $false
    'extensions.ignoreRecommendations' = $true
    'workbench.enableExperiments' = $false
    'workbench.settings.enableNaturalLanguageSearch' = $false
    'workbench.editorAssociations' = @{
        '*.[mM][dD]' = 'vscmdr.reader'
        '*.[mM][aA][rR][kK][dD][oO][wW][nN]' = 'vscmdr.reader'
        '*.[mM][kK][dD]' = 'vscmdr.reader'
    }
    'files.readonlyInclude' = @{
        '**/*.[mM][dD]' = $true
        '**/*.[mM][aA][rR][kK][dD][oO][wW][nN]' = $true
        '**/*.[mM][kK][dD]' = $true
    }
}
if ($vscVersion -ge [version]'1.104.0') { $vscSettings['chat.disableAIFeatures'] = $true }
[IO.File]::WriteAllText(
    (Join-Path $vscUserSettings 'settings.json'),
    ($vscSettings | ConvertTo-Json -Depth 5),
    [Text.UTF8Encoding]::new($false)
)
$vscOldMode = $env:VSCMDR_P0
$vscOldFile = $env:VSCMDR_P0_FILE
$vscOldSession = $env:VSCMDR_P0_SESSION
$vscInheritedEnvironment = @{}
Get-ChildItem Env: | Where-Object { $_.Name.StartsWith('VSCODE_', [StringComparison]::OrdinalIgnoreCase) } | ForEach-Object {
    $vscInheritedEnvironment[$_.Name] = $_.Value
}
$vscOldElectronMode = $env:ELECTRON_RUN_AS_NODE
$vscOldIntegration = $env:VSCMDR_INTEGRATION
$vscOldReport = $env:VSCMDR_INTEGRATION_REPORT
try {
    foreach ($vscEnvironmentName in $vscInheritedEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($vscEnvironmentName, $null, 'Process')
    }
    $env:ELECTRON_RUN_AS_NODE = $null
    $env:VSCMDR_P0 = '1'
    $env:VSCMDR_P0_FILE = $FilePath
    $env:VSCMDR_P0_SESSION = $vscSessionRoot
    $env:VSCMDR_INTEGRATION = $null
    $env:VSCMDR_INTEGRATION_REPORT = $null
    $vscArguments = @(
        '--new-window',
        '--user-data-dir', $vscUserData,
        '--extensions-dir', $vscExtensionRoot,
        ('--extensionDevelopmentPath=' + $vscProjectRoot)
    )
    if ($IntegrationTest) {
        if (-not $FilePath) { throw '-IntegrationTest requires -FilePath pointing to the supplied demonstration Markdown.' }
        $env:VSCMDR_INTEGRATION = '1'
        $env:VSCMDR_INTEGRATION_REPORT = Join-Path $vscSessionRoot 'integration-result.json'
        $vscArguments += '--extensionTestsPath=' + (Join-Path $vscProjectRoot 'tests\vscode\run.cjs')
        Write-Output ('Integration report: ' + $env:VSCMDR_INTEGRATION_REPORT)
    }
    Write-Output ('Prototype session: ' + $vscSessionRoot)
    & $vscExe @vscArguments
} finally {
    $env:VSCMDR_P0 = $vscOldMode
    $env:VSCMDR_P0_FILE = $vscOldFile
    $env:VSCMDR_P0_SESSION = $vscOldSession
    foreach ($vscEnvironmentName in $vscInheritedEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($vscEnvironmentName, $vscInheritedEnvironment[$vscEnvironmentName], 'Process')
    }
    $env:ELECTRON_RUN_AS_NODE = $vscOldElectronMode
    $env:VSCMDR_INTEGRATION = $vscOldIntegration
    $env:VSCMDR_INTEGRATION_REPORT = $vscOldReport
}
~~~~~~

### 文件 14

[.gitignore](prototype/.gitignore)

~~~~~~text
node_modules/
dist/
.audit/
*.vsix
~~~~~~

### 文件 15

[tests/core.test.cjs](prototype/tests/core.test.cjs)

~~~~~~javascript
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const core = require('../dist/core.cjs');
const workerPath = path.resolve(__dirname, '../dist/render-worker.cjs');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0rUAAAAASUVORK5CYII=', 'base64');
let folder;
let source;

before(async () => {
  folder = await fs.mkdtemp(path.join(os.tmpdir(), 'vscmdr-p0-test-'));
  await fs.mkdir(path.join(folder, 'docs'));
  source = path.join(folder, 'docs', '中文 文件.MD');
  await fs.writeFile(source, '\ufeff# 中文标题\n\n正文与 UTF-8 BOM。\n');
  await fs.writeFile(path.join(folder, '图片 空格.png'), png);
  await fs.writeFile(path.join(folder, 'busy-worker.cjs'), 'while (true) {}');
});

after(async () => {
  const resolved = path.resolve(folder);
  const relative = path.relative(path.resolve(os.tmpdir()), resolved);
  assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
  assert(path.basename(resolved).startsWith('vscmdr-p0-test-'));
  await fs.rm(resolved, { recursive: true, force: true });
});

test('opens a real uppercase Markdown path and normalizes equivalent paths', async () => {
  assert.equal(await core.canonicalMarkdown(source), await fs.realpath(source));
  assert.equal(await core.canonicalMarkdown(path.join(folder, 'docs', '..', 'docs', '中文 文件.MD')), await fs.realpath(source));
});

test('accepts markdown and mkd suffixes', async () => {
  for (const suffix of ['.markdown', '.mkd']) {
    const file = path.join(folder, 'extra' + suffix);
    await fs.writeFile(file, '# Extra');
    assert.equal(await core.canonicalMarkdown(file), await fs.realpath(file));
  }
});

test('decodes UTF-8 BOM without changing the source bytes', async () => {
  const before = await fs.readFile(source);
  assert.equal(await core.readMarkdown(source), '# 中文标题\n\n正文与 UTF-8 BOM。\n');
  assert.deepEqual(await fs.readFile(source), before);
});

test('rejects unsupported suffixes and missing files without creating them', async () => {
  const file = path.join(folder, 'unsupported.txt');
  await fs.writeFile(file, '# Text');
  await assert.rejects(core.canonicalMarkdown(file), /请选择/);
  const missing = path.join(folder, 'missing.md');
  await assert.rejects(core.canonicalMarkdown(missing));
  await assert.rejects(fs.stat(missing), { code: 'ENOENT' });
});

test('refuses a directory named with an md suffix', async () => {
  const directory = path.join(folder, 'folder.md');
  await fs.mkdir(directory);
  await assert.rejects(core.canonicalMarkdown(directory));
});

test('rejects non UTF-8 and binary documents', async () => {
  const gbk = path.join(folder, 'gbk.md');
  const binary = path.join(folder, 'binary.md');
  await fs.writeFile(gbk, Buffer.from([0xd6, 0xd0, 0xce, 0xc4]));
  await fs.writeFile(binary, Buffer.from([65, 0, 66]));
  await assert.rejects(core.readMarkdown(gbk), /UTF-8/);
  await assert.rejects(core.readMarkdown(binary), /二进制/);
});

test('enforces a byte limit before rendering and refuses overlong lines', async () => {
  const large = path.join(folder, 'large.md');
  const longLine = path.join(folder, 'line.md');
  await fs.writeFile(large, Buffer.alloc(core.MAX_DOCUMENT_BYTES + 1, 65));
  await fs.writeFile(longLine, 'A'.repeat(core.MAX_LINE_LENGTH + 1));
  await assert.rejects(core.readMarkdown(large), /上限/);
  await assert.rejects(core.readMarkdown(longLine), /超长单行/);
});

test('accepts CR-only line endings within the per-line budget', async () => {
  const file = path.join(folder, 'classic-lines.md');
  const text = 'a'.repeat(40_000) + '\r' + 'b'.repeat(40_000);
  await fs.writeFile(file, text);
  assert.equal(await core.readMarkdown(file), text);
});

test('cancels a file read before opening a file', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(core.readBounded(source, 1000, controller.signal), /取消/);
});

test('resolves parent images, Unicode, spaces and literal hash filenames', () => {
  const target = core.resolveReference(source, '../图片%20空格.png');
  assert.equal(target.kind, 'file');
  assert.equal(target.path, path.join(folder, '图片 空格.png'));
  const hash = core.resolveReference(source, './a%23b.md#中文标题');
  assert.equal(hash.path, path.join(folder, 'docs', 'a#b.md'));
  assert.equal(hash.fragment, '中文标题');
});

test('distinguishes an explicit top-of-document anchor from an ordinary open', () => {
  assert.equal(core.resolveReference(source, '#').fragment, '');
  assert.equal(core.resolveReference(source, './中文%20文件.MD').fragment, undefined);
});

test('allows website links and blocks executable protocols', () => {
  assert.equal(core.resolveReference(source, 'https://example.com').kind, 'web');
  assert.throws(() => core.resolveReference(source, 'command:workbench.action.files.save'), /协议/);
  assert.throws(() => core.resolveReference(source, 'javascript:alert(1)'), /协议/);
});

test('loads parent-directory raster images and rejects disguised HTML', async () => {
  const image = await core.loadLocalImage(source, '../图片%20空格.png');
  assert.match(image.data, /^data:image\/png;base64,/);
  assert.equal(image.bytes, png.length);
  await fs.writeFile(path.join(folder, 'fake.png'), '<script>alert(1)</script>');
  await assert.rejects(core.loadLocalImage(source, '../fake.png'), /本地图片/);
  await assert.rejects(core.loadLocalImage(source, 'https://example.com/image.png'), /本地图片/);
});

test('rejects oversized image dimensions and incomplete image headers', async () => {
  const huge = Buffer.from(png);
  huge.writeUInt32BE(20_000, 16);
  await fs.writeFile(path.join(folder, 'huge.png'), huge);
  await fs.writeFile(path.join(folder, 'truncated.png'), png.subarray(0, 8));
  await assert.rejects(core.loadLocalImage(source, '../huge.png'), /像素|尺寸/);
  await assert.rejects(core.loadLocalImage(source, '../truncated.png'));
});

test('refuses automatic image access to a different network share', () => {
  assert.throws(() => core.resolveImageReference(source, 'file://fileserver/share/image.png'), /网络共享/);
  if (process.platform === 'win32') {
    const unc = '\\\\fileserver\\share\\docs\\a.md';
    assert.equal(core.resolveImageReference(unc, '../image.png'), '\\\\fileserver\\share\\image.png');
    assert.throws(() => core.resolveImageReference(unc, 'file://fileserver/other/image.png'), /网络共享/);
  }
});

test('renders actual Markdown, tables, highlighted code and unmodified copy text', async () => {
  const markdown = '# 示例\n\n**正文**\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n~~~js\nconst value = 1;\n~~~\n';
  const result = await core.renderMarkdown(workerPath, markdown);
  assert.match(result.html, /<strong>正文<\/strong>/);
  assert.match(result.html, /<table>/);
  assert.match(result.html, /hljs-keyword/);
  assert.equal(result.codeBlocks[0], 'const value = 1;\n');
  assert.equal(result.headings[0].text, '示例');
});

test('provides copy text for indented as well as fenced code blocks', async () => {
  const result = await core.renderMarkdown(workerPath, '    first();\n      nested();\n\n~~~text\nsecond();\n~~~\n');
  assert.deepEqual(result.codeBlocks, ['first();\n  nested();\n', 'second();\n']);
  assert.equal((result.html.match(/data-copy-id=/g) ?? []).length, 2);
});

test('rejects excessive parsed structure and heading counts', async () => {
  await assert.rejects(core.renderMarkdown(workerPath, '# heading\n'.repeat(2001)), /标题/);
  await assert.rejects(core.renderMarkdown(workerPath, '- x\n'.repeat(15_000)), /结构|节点/);
});

test('generates unique namespaced heading IDs and ignores fenced false headings', async () => {
  const result = await core.renderMarkdown(workerPath, '# open\n# open\n# path\n\n~~~md\n# fake\n~~~');
  assert.deepEqual(result.headings.map(item => item.id), ['open', 'open-1', 'path']);
  assert.match(result.html, /id="vscmdr-heading-open"/);
  assert.doesNotMatch(result.html, /<h1[^>]+id="open"/);
  assert.equal(result.headings.length, 3);
});

test('escapes document HTML and stores image/link references outside HTML', async () => {
  const result = await core.renderMarkdown(workerPath, '<script>alert(1)</script>\n\n![图](../图片.png)\n\n[章节](other.md#title)');
  assert.doesNotMatch(result.html, /<script>/);
  assert.match(result.html, /&lt;script&gt;/);
  assert.deepEqual(result.images, [{ id: 0, href: '../%E5%9B%BE%E7%89%87.png' }]);
  assert.equal(result.links[0], 'other.md#title');
  assert.doesNotMatch(result.html, /src="\.\.\//);
});

test('validates Webview messages and rejects missing, negative or stale-shaped indexes', () => {
  assert(core.isClientMessage({ type: 'ready' }));
  assert(core.isClientMessage({ type: 'link', version: 1, index: 0 }));
  assert(!core.isClientMessage({ type: 'save' }));
  assert(!core.isClientMessage({ type: 'copy', version: '1', index: 0 }));
  assert(!core.isClientMessage({ type: 'link', version: 1, index: -1 }));
});

test('timeout terminates a non-responsive worker', { timeout: 3000 }, async () => {
  await assert.rejects(
    core.renderMarkdown(path.join(folder, 'busy-worker.cjs'), '', undefined, 50), /超时/
  );
});

test('abort terminates an active worker and pre-aborted input never starts rendering', { timeout: 3000 }, async () => {
  const controller = new AbortController();
  const active = core.renderMarkdown(path.join(folder, 'busy-worker.cjs'), '', controller.signal);
  setTimeout(() => controller.abort(), 30);
  await assert.rejects(active, /取消/);
  await assert.rejects(core.renderMarkdown(workerPath, '# Text', controller.signal), /取消/);
});

test('malformed worker replies and unexpected exits reject without crashing the host', async () => {
  const malformed = path.join(folder, 'malformed-worker.cjs');
  const empty = path.join(folder, 'empty-worker.cjs');
  await fs.writeFile(malformed, "require('node:worker_threads').parentPort.postMessage(null)");
  await fs.writeFile(empty, '');
  await assert.rejects(core.renderMarkdown(malformed, ''), /数据无效/);
  await assert.rejects(core.renderMarkdown(empty, ''), /提前退出/);
});

test('render entry refuses oversized input and invalid timeouts', async () => {
  await assert.rejects(core.renderMarkdown(workerPath, 'x'.repeat(core.MAX_DOCUMENT_BYTES + 1)), /上限/);
  await assert.rejects(core.renderMarkdown(workerPath, '# Text', undefined, 0), /超时/);
});

test('reads and renders the actual specification documents without changing hashes', async () => {
  const root = path.resolve(__dirname, '../..');
  const names = (await fs.readdir(root)).filter(name => name.endsWith('.md'));
  assert(names.length >= 4);
  const hash = data => createHash('sha256').update(data).digest('hex');
  const beforeNames = await fs.readdir(root);
  for (const name of names) {
    const file = path.join(root, name);
    const before = hash(await fs.readFile(file));
    const markdown = await core.readMarkdown(file);
    const rendered = await core.renderMarkdown(workerPath, markdown);
    assert(rendered.html.length > 0);
    assert.equal(hash(await fs.readFile(file)), before);
  }
  assert.deepEqual(await fs.readdir(root), beforeNames);
});
~~~~~~

### 文件 16

[examples/docs/演示 文档.md](prototype/examples/docs/%E6%BC%94%E7%A4%BA%20%E6%96%87%E6%A1%A3.md)

~~~~~~markdown
# VscMdr 原型展示

这是一份 **只读 Markdown** 文档。打开后应直接显示正文，而不是可编辑源码。

## 基础排版

- 中文与空格路径。
- **加粗**、*强调*、~~删除线~~与 `行内代码`。
- 标题大纲和文档内跳转。

> 选择正文和复制代码不会改变源文件。

| 功能 | 本原型 |
| --- | --- |
| 选择本地文件 | 支持 |
| Markdown 正文 | 支持 |
| 源码编辑 | 不提供 |

## 代码展示

~~~javascript
const name = "VscMdr";
console.log(`Hello, ${name}`);
~~~

## 本地图片

下面的图片位于文档上级目录，文件名含中文和空格。

![本地图片](../images/示意%20图.png)

## 文档链接

- [跳到代码展示](#代码展示)
- [回到文首](#)
- [打开关联文档](../关联文档.md#关联章节)
- [Markdown 官方说明](https://code.visualstudio.com/docs/languages/markdown)

## 保护与边界

以下 HTML 应作为文字显示，不执行脚本。

<script>document.body.textContent = "不应执行";</script>

原型暂未呈现数学公式、Mermaid 图形及文档内查找。它们仍属于后续完整首版的必需能力。
~~~~~~

### 文件 17

[examples/关联文档.md](prototype/examples/%E5%85%B3%E8%81%94%E6%96%87%E6%A1%A3.md)

~~~~~~markdown
# 关联文档

## 关联章节

如果从演示文档跳转至此，应定位到这一章节。

[返回演示文档](docs/演示%20文档.md#文档链接)
~~~~~~

### 文件 18

[src/limits.ts](prototype/src/limits.ts)

~~~~~~typescript
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
export const MAX_LINE_LENGTH = 65_536;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGE_TOTAL_BYTES = 8 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 8192;
export const MAX_IMAGE_PIXELS = 16_000_000;
export const MAX_IMAGE_TOTAL_PIXELS = 32_000_000;
export const MAX_IMAGE_REFERENCES = 100;
export const MAX_HEADINGS = 2000;
export const MAX_RENDER_TOKENS = 50_000;
export const MAX_HTML_LENGTH = 4 * 1024 * 1024;
~~~~~~

### 文件 19

[tests/helpers.cjs](prototype/tests/helpers.cjs)

~~~~~~javascript
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const Module = require('node:module');
const { pathToFileURL } = require('node:url');

const projectRoot = path.resolve(__dirname, '..');
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

async function until(predicate, description = 'condition', timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() >= deadline) assert.fail('Timed out waiting for ' + description);
    await sleep(10);
  }
}

function emitter() {
  const listeners = new Set();
  return {
    event(listener) { listeners.add(listener); return { dispose: () => listeners.delete(listener) }; },
    fire(value) { for (const listener of [...listeners]) listener(value); }
  };
}

async function createHost(t, options = {}) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'vscmdr-host-test-'));
  const commands = new Map();
  const panels = [];
  const errors = [];
  const warnings = [];
  const log = [];
  const copied = [];
  const external = [];
  const updates = [];
  let provider;
  let openCalls = 0;
  const envNames = ['VSCMDR_P0', 'VSCMDR_P0_FILE', 'VSCMDR_P0_SESSION'];
  const oldEnv = Object.fromEntries(envNames.map(name => [name, process.env[name]]));
  for (const name of envNames) delete process.env[name];
  if (options.prototype) {
    process.env.VSCMDR_P0 = '1';
    process.env.VSCMDR_P0_SESSION = folder;
  }

  class Uri {
    constructor(fsPath, scheme = 'file', href) { this.fsPath = fsPath; this.scheme = scheme; this.href = href; }
    static file(filePath) { return new Uri(path.resolve(filePath)); }
    static joinPath(uri, ...parts) { return new Uri(path.join(uri.fsPath, ...parts), uri.scheme); }
    static parse(href) { return new Uri('', new URL(href).protocol.slice(0, -1), href); }
    toString() { return this.href ?? pathToFileURL(this.fsPath).href; }
  }

  function panel(viewType, title) {
    const received = emitter();
    const disposed = emitter();
    const changed = emitter();
    const item = {
      viewType, title, visible: true, disposed: false, reveals: 0,
      webview: {
        options: {}, html: '', cspSource: 'https://vscode-resource.test', posted: [],
        asWebviewUri: uri => uri,
        onDidReceiveMessage: received.event,
        async postMessage(message) {
          if (item.disposed) return false;
          this.posted.push(structuredClone(message));
          return true;
        }
      },
      onDidDispose: disposed.event,
      onDidChangeViewState: changed.event,
      reveal() { this.reveals++; this.visible = true; changed.fire({ webviewPanel: this }); },
      receive(message) { received.fire({ token: this.token, ...message }); },
      dispose() { if (!this.disposed) { this.disposed = true; disposed.fire(); } },
      get token() { return /data-token="([a-f0-9]+)"/.exec(this.webview.html)?.[1]; }
    };
    panels.push(item);
    return item;
  }

  const values = new Map();
  const context = {
    subscriptions: [], extensionPath: projectRoot, extensionUri: Uri.file(projectRoot),
    globalStorageUri: Uri.file(options.ordinaryStorage ? path.join(folder, 'ordinary', 'globalStorage') : path.join(folder, 'user-data', 'User', 'globalStorage', 'local-vscmdr.vscmdr-prototype')),
    globalState: { get: key => values.get(key), async update(key, value) { values.set(key, value); } }
  };
  const mock = {
    Uri, ViewColumn: { One: 1 }, ConfigurationTarget: { Global: 1 },
    workspace: {
      workspaceFolders: undefined,
      getConfiguration() { return {
        inspect: () => ({ defaultValue: options.autoUpdateDefault ?? false }),
        async update(...args) {
          updates.push(args);
          if (options.rejectConfig) throw new Error('configuration is managed by policy');
        }
      }; }
    },
    env: {
      clipboard: { async writeText(text) { copied.push(text); } },
      async openExternal(uri) { external.push(uri.toString()); return true; }
    },
    commands: {
      registerCommand(name, fn) { commands.set(name, fn); return { dispose: () => commands.delete(name) }; },
      async executeCommand(name, uri, viewType) {
        assert.equal(name, 'vscode.openWith');
        assert.equal(viewType, 'vscmdr.reader');
        openCalls++;
        await options.beforeOpen?.();
        const document = await provider.openCustomDocument(uri, {}, { isCancellationRequested: false });
        await provider.resolveCustomEditor(document, panel(viewType, path.basename(uri.fsPath)), { isCancellationRequested: false });
      }
    },
    window: {
      createOutputChannel() { return { appendLine: text => log.push(text), dispose() {} }; },
      showErrorMessage: async text => { errors.push(text); },
      showWarningMessage: async text => { warnings.push(text); },
      showOpenDialog: async () => options.selection?.map(Uri.file),
      registerCustomEditorProvider(viewType, value) {
        assert.equal(viewType, 'vscmdr.reader'); provider = value;
        return { dispose() {} };
      },
      createWebviewPanel: (viewType, title) => panel(viewType, title)
    }
  };
  const file = path.join(projectRoot, 'dist', 'extension.cjs');
  const extension = new Module(file, module);
  extension.filename = file;
  extension.paths = Module._nodeModulePaths(projectRoot);
  const localRequire = Module.createRequire(file);
  extension.require = name => name === 'vscode' ? mock : localRequire(name);
  extension._compile(await fs.readFile(file, 'utf8'), file);
  t.after(async () => {
    for (const subscription of [...context.subscriptions].reverse()) subscription.dispose();
    for (const name of envNames) {
      if (oldEnv[name] === undefined) delete process.env[name];
      else process.env[name] = oldEnv[name];
    }
    const relative = path.relative(os.tmpdir(), folder);
    assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
    assert(path.basename(folder).startsWith('vscmdr-host-test-'));
    await fs.rm(folder, { recursive: true, force: true });
  });
  await extension.exports.activate(context);
  return {
    folder, context, commands, panels, errors, warnings, log, copied, external, updates, Uri,
    get provider() { return provider; }, get openCalls() { return openCalls; },
    async file(name = 'sample.md', markdown = '# Chapter\n\n[Go](#chapter)\n\n~~~js\nconst value = 1;\n~~~\n') {
      const target = path.join(folder, name);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, markdown);
      return target;
    },
    async open(filePath, fragment) {
      await provider.open(Uri.file(filePath), fragment);
      return panels.find(item => item.viewType === 'vscmdr.reader' && !item.disposed && item.title === path.basename(filePath));
    }
  };
}

async function ready(panel) {
  panel.receive({ type: 'ready' });
  await until(() => panel.webview.posted.some(message => message.type === 'render' || message.type === 'error'), 'reader render');
  const result = panel.webview.posted.findLast(message => message.type === 'render');
  assert(result, JSON.stringify(panel.webview.posted));
  return result.payload;
}

module.exports = { createHost, ready, until, sleep, projectRoot };
~~~~~~

### 文件 20

[tests/extension.test.cjs](prototype/tests/extension.test.cjs)

~~~~~~javascript
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHost, ready, until, sleep } = require('./helpers.cjs');

test('concurrent opens share a single pending editor and keep the latest explicit anchor', async t => {
  const host = await createHost(t, { beforeOpen: () => sleep(30) });
  const source = await host.file();
  await Promise.all([
    host.provider.open(host.Uri.file(source), 'old'),
    host.provider.open(host.Uri.file(source), 'chapter')
  ]);
  assert.equal(host.openCalls, 1);
  assert.equal(host.panels.filter(panel => !panel.disposed).length, 1);
  const panel = host.panels.find(item => !item.disposed);
  await ready(panel);
  await until(() => panel.webview.posted.some(message => message.type === 'jump'), 'initial anchor');
  assert.equal(panel.webview.posted.findLast(message => message.type === 'jump').id, 'chapter');
});

test('reopening a visible document preserves its payload and does not start another render', async t => {
  const host = await createHost(t);
  const source = await host.file();
  const panel = await host.open(source);
  await ready(panel);
  const renders = panel.webview.posted.filter(message => message.type === 'render').length;
  await host.open(source);
  assert.equal(host.openCalls, 1);
  assert.equal(panel.webview.posted.filter(message => message.type === 'render').length, renders);
  assert(panel.reveals >= 1);
});

test('different directories with the same filename keep separate document identities', async t => {
  const host = await createHost(t);
  await host.open(await host.file('a/README.md', '# First'));
  await host.open(await host.file('b/README.md', '# Second'));
  assert.equal(host.panels.length, 2);
  const first = await ready(host.panels[0]);
  const second = await ready(host.panels[1]);
  assert.notEqual(first.path, second.path);
  assert.match(first.html, /First/);
  assert.match(second.html, /Second/);
});

test('deleted source keeps snapshot anchor navigation and code copying usable', async t => {
  const host = await createHost(t);
  const source = await host.file();
  const panel = await host.open(source);
  const payload = await ready(panel);
  await fs.unlink(source);
  panel.receive({ type: 'refresh' });
  await until(() => panel.webview.posted.some(message => message.type === 'error'), 'stale snapshot');
  assert.equal(panel.webview.posted.findLast(message => message.type === 'error').stale, true);
  panel.receive({ type: 'link', version: payload.version, index: 0 });
  panel.receive({ type: 'copy', version: payload.version, index: 0 });
  await until(() => panel.webview.posted.some(message => message.type === 'jump') || host.errors.length, 'snapshot anchor');
  assert.deepEqual(host.errors, []);
  assert.equal(panel.webview.posted.findLast(message => message.type === 'jump').id, 'chapter');
  await until(() => host.copied.length === 1, 'snapshot copy');
  assert.equal(host.copied[0], payload.codeBlocks[0]);
});

test('refreshes replace the payload and reject messages for the previous content version', async t => {
  const host = await createHost(t);
  const source = await host.file();
  const panel = await host.open(source);
  const before = await ready(panel);
  await fs.writeFile(source, '# Changed\n\n~~~text\nnew text\n~~~\n');
  panel.receive({ type: 'refresh' });
  await until(() => panel.webview.posted.filter(message => message.type === 'render').length === 2, 'refreshed content');
  const latest = panel.webview.posted.findLast(message => message.type === 'render').payload;
  assert(latest.version > before.version);
  assert.match(latest.html, /Changed/);
  panel.receive({ type: 'copy', version: before.version, index: 0 });
  panel.receive({ type: 'copy', version: latest.version, index: 0 });
  await until(() => host.copied.length === 1, 'new copy');
  assert.deepEqual(host.copied, ['new text\n']);
});

test('wrong tokens and out-of-range indexes cannot invoke host actions', async t => {
  const host = await createHost(t);
  const panel = await host.open(await host.file());
  const payload = await ready(panel);
  panel.receive({ type: 'copy', token: 'wrong', version: payload.version, index: 0 });
  panel.receive({ type: 'link', version: payload.version, index: 9999 });
  panel.receive({ type: 'copy', version: payload.version, index: -1 });
  await sleep(30);
  assert.equal(host.copied.length, 0);
  assert.equal(host.external.length, 0);
  assert.equal(host.openCalls, 1);
});

test('cross-document links use the reader and website links use the external browser', async t => {
  const host = await createHost(t);
  await host.file('target.md', '# Target');
  const panel = await host.open(await host.file('source.md', '# Source\n\n[Target](target.md#target)\n\n[Web](https://example.com/a)'));
  const payload = await ready(panel);
  panel.receive({ type: 'link', version: payload.version, index: 0 });
  await until(() => host.panels.length === 2, 'target reader');
  await ready(host.panels[1]);
  assert.equal(host.panels[1].webview.posted.findLast(message => message.type === 'jump').id, 'target');
  panel.receive({ type: 'link', version: payload.version, index: 1 });
  await until(() => host.external.length === 1, 'external browser');
  assert.deepEqual(host.external, ['https://example.com/a']);
});

test('closing during a refresh prevents later results and releases the document', async t => {
  const host = await createHost(t);
  const source = await host.file();
  const panel = await host.open(source);
  panel.receive({ type: 'ready' });
  panel.dispose();
  await sleep(80);
  assert(!panel.webview.posted.some(message => message.type === 'render'));
  const reopened = await host.open(source);
  assert.notEqual(reopened, panel);
  await ready(reopened);
});

test('ordinary extension activation never updates global configuration', async t => {
  const host = await createHost(t, { prototype: true, ordinaryStorage: true });
  assert.equal(host.updates.length, 0);
  assert.equal(host.panels.length, 0);
});

test('a configuration policy error leaves reader commands registered', async t => {
  const host = await createHost(t, { prototype: true, rejectConfig: true });
  assert(host.commands.has('vscmdr.open'));
  const panel = await host.open(await host.file());
  await ready(panel);
  assert.equal(host.warnings.length, 1);
});

test('newer auto-update schemas are disabled using their string value', async t => {
  const host = await createHost(t, { prototype: true, autoUpdateDefault: 'on' });
  assert.deepEqual(host.updates, [['autoUpdate', 'off', 1]]);
  assert.equal(host.panels.filter(panel => panel.viewType === 'vscmdr.home').length, 1);
});

test('a failed open releases its reservation so the next request can succeed', async t => {
  let fail = true;
  const host = await createHost(t, { beforeOpen() { if (fail) { fail = false; throw new Error('open failed'); } } });
  const source = await host.file();
  await assert.rejects(host.open(source), /open failed/);
  const panel = await host.open(source);
  await ready(panel);
  assert.equal(host.openCalls, 2);
});

test('quick consecutive refreshes only publish the newest request', async t => {
  const host = await createHost(t);
  const source = await host.file();
  const panel = await host.open(source);
  await ready(panel);
  panel.receive({ type: 'refresh' });
  panel.receive({ type: 'refresh' });
  await until(() => panel.webview.posted.some(message => message.type === 'render' && message.payload.version === 3), 'latest refresh');
  assert(!panel.webview.posted.some(message => message.type === 'render' && message.payload.version === 2));
});

test('missing resources keep the Markdown body and expose a resource warning', async t => {
  const host = await createHost(t);
  const panel = await host.open(await host.file('images.md', '# Still readable\n\n![missing](missing.png)'));
  const payload = await ready(panel);
  assert.match(payload.html, /Still readable/);
  assert.equal(payload.images.length, 1);
  assert.deepEqual(payload.imageData, {});
  assert.match(payload.warnings.join(' '), /图片未加载/);
});
~~~~~~

### 文件 21

[tests/webview.test.cjs](prototype/tests/webview.test.cjs)

~~~~~~javascript
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const { createHost, projectRoot } = require('./helpers.cjs');

async function page(t, home = false) {
  const host = await createHost(t);
  host.commands.get('vscmdr.home')();
  const panel = host.panels[0];
  const html = panel.webview.html.replace('data-home="true"', 'data-home="' + home + '"');
  const { window, document } = parseHTML(html);
  const frames = [];
  const sent = [];
  let acquisitions = 0;
  const body = document.getElementById('document');
  Object.defineProperties(body, {
    scrollHeight: { get: () => 3000 },
    clientHeight: { get: () => 1000 }
  });
  body.scrollTop = 0;
  window.HTMLElement.prototype.scrollIntoView = function() { body.scrollTop = 800; };
  const timers = new Set();
  t.after(() => { for (const timer of timers) clearTimeout(timer); });
  const script = await fs.readFile(path.join(projectRoot, 'dist/webview/main.js'), 'utf8');
  vm.runInNewContext(script, {
    document, window, console, Element: window.Element, HTMLElement: window.HTMLElement,
    // Layout and theme mutation delivery are browser concerns; use an explicit observer stub.
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: callback => { frames.push(callback); return frames.length; },
    setTimeout: (callback, delay) => { const timer = setTimeout(callback, delay); timers.add(timer); return timer; },
    clearTimeout,
    acquireVsCodeApi() { acquisitions++; return { postMessage: value => sent.push(value) }; }
  });
  const send = message => {
    const event = new window.Event('message');
    event.data = { token: panel.token, ...message };
    window.dispatchEvent(event);
  };
  return {
    window, document, body, sent, html, token: panel.token,
    get acquisitions() { return acquisitions; }, send,
    flush() { for (const callback of frames.splice(0)) callback(); }
  };
}

function payload(version = 1, title = 'Current') {
  return {
    version, path: 'C:\\docs\\source.md',
    html: '<h1 id="vscmdr-heading-chapter" data-reader-heading> ' + title + '</h1><a href="#" data-link-id="0">Go</a><button data-copy-id="0">Copy</button>',
    headings: [{ id: 'chapter', text: title, level: 1, line: 0 }],
    links: ['#chapter'], images: [], codeBlocks: ['const value = 1;\n'], imageData: {}, warnings: []
  };
}

test('reader acquires the API once and only emits indexed host actions', async t => {
  const ui = await page(t);
  assert.equal(ui.acquisitions, 1);
  assert.equal(ui.sent[0].type, 'ready');
  ui.send({ type: 'render', payload: payload() });
  ui.flush();
  ui.document.querySelector('a[data-link-id]').click();
  ui.document.querySelector('button[data-copy-id]').click();
  assert.deepEqual(JSON.parse(JSON.stringify(ui.sent.slice(1))), [
    { type: 'rendered', version: 1, token: ui.token },
    { type: 'link', version: 1, index: 0, token: ui.token },
    { type: 'copy', version: 1, index: 0, token: ui.token }
  ]);
});

test('a stale render or stale error cannot replace a newer document version', async t => {
  const ui = await page(t);
  ui.send({ type: 'loading', version: 2, path: payload().path });
  ui.send({ type: 'render', payload: payload(2, 'New content') });
  ui.send({ type: 'render', payload: payload(1, 'Old content') });
  ui.send({ type: 'error', version: 1, message: 'Old failure', stale: true });
  ui.flush();
  assert.match(ui.body.textContent, /New content/);
  assert.doesNotMatch(ui.body.textContent, /Old content/);
  assert.doesNotMatch(ui.document.getElementById('notice').textContent, /Old failure/);
});

test('copy feedback cannot erase a stale snapshot status or warning', async t => {
  const ui = await page(t);
  ui.send({ type: 'render', payload: payload() });
  ui.send({ type: 'loading', version: 2, path: payload().path });
  ui.send({ type: 'error', version: 2, message: 'Source was deleted', stale: true });
  ui.send({ type: 'copied', version: 1 });
  assert.match(ui.document.getElementById('state').textContent, /旧快照/);
  assert.match(ui.document.getElementById('notice').textContent, /Source was deleted/);
  assert.match(ui.document.getElementById('copy-state').textContent, /已复制/);
});

test('initial loading and failure show the attempted path and a useful error body', async t => {
  const ui = await page(t);
  ui.send({ type: 'loading', version: 1, path: payload().path });
  assert.equal(ui.document.getElementById('path').textContent, payload().path);
  ui.send({ type: 'error', version: 1, message: 'Not UTF-8', stale: false });
  assert.match(ui.body.textContent, /无法|失败/);
  assert.match(ui.document.getElementById('notice').textContent, /Not UTF-8/);
});

test('invalid raster data becomes a text placeholder when the browser rejects it', async t => {
  const ui = await page(t);
  const value = payload();
  value.html = '<img data-resource-id="0" alt="Broken picture">';
  value.imageData = { 0: 'data:image/png;base64,broken' };
  ui.send({ type: 'render', payload: value });
  ui.document.querySelector('img').dispatchEvent(new ui.window.Event('error'));
  assert.equal(ui.document.querySelector('img'), null);
  assert.match(ui.body.textContent, /图片未加载.*Broken picture/);
});

test('a jump queued before a new render cannot move the newer document', async t => {
  const ui = await page(t);
  ui.send({ type: 'render', payload: payload() });
  ui.flush();
  ui.send({ type: 'jump', version: 1, id: 'chapter' });
  ui.send({ type: 'render', payload: payload(2) });
  ui.flush();
  assert.equal(ui.body.scrollTop, 0);
});

test('refresh preserves progress and outline titles are inserted as plain text', async t => {
  const ui = await page(t);
  ui.send({ type: 'render', payload: payload() });
  ui.flush();
  ui.body.scrollTop = 600;
  const updated = payload(2);
  updated.headings[0].text = '<img src=x onerror=alert(1)>';
  ui.send({ type: 'render', payload: updated });
  ui.flush();
  assert.equal(ui.body.scrollTop, 600);
  assert.equal(ui.document.querySelector('#outline img'), null);
  assert.match(ui.document.getElementById('outline').textContent, /<img src=x/);
});

test('home exposes open and rejects page drag-and-drop without requesting a file path', async t => {
  const ui = await page(t, true);
  assert.equal(ui.sent.length, 0);
  assert.equal(ui.document.getElementById('refresh').hidden, true);
  const drop = new ui.window.Event('drop', { bubbles: true, cancelable: true });
  ui.document.dispatchEvent(drop);
  assert.equal(drop.defaultPrevented, true);
  assert.equal(ui.sent.length, 0);
  ui.document.getElementById('open').click();
  assert.equal(ui.sent[0].type, 'open');
  assert.match(ui.html, /connect-src 'none'/);
  assert.doesNotMatch(ui.html, /unsafe-inline|unsafe-eval/);
});
~~~~~~

### 文件 22

[tests/startup.test.cjs](prototype/tests/startup.test.cjs)

~~~~~~javascript
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const run = promisify(execFile);
const script = path.resolve(__dirname, '../scripts/start.ps1');
const windows = process.platform === 'win32';
let folder;
let executable;
let localAppData;
const sessions = [];

before(async () => {
  if (!windows) return;
  folder = await fs.mkdtemp(path.join(os.tmpdir(), 'vscmdr-launch-test-'));
  executable = path.join(folder, 'Code fixture with spaces', 'Code.exe');
  await fs.mkdir(path.dirname(executable));
  const compile = `
$source = @'
using System;
using System.IO;
using System.Collections.Generic;
[assembly: System.Reflection.AssemblyProduct("Visual Studio Code")]
[assembly: System.Reflection.AssemblyInformationalVersion("1.90.0")]
public static class VscMdrCodeFixture {
  public static void Main(string[] args) {
    var lines = new List<string>(args);
    foreach (var name in new[] { "VSCMDR_P0", "VSCMDR_P0_FILE", "VSCMDR_P0_SESSION", "VSCODE_PORTABLE", "VSCODE_CODE_CACHE_PATH", "VSCODE_NLS_CONFIG", "ELECTRON_RUN_AS_NODE" }) {
      lines.Add(name + "=" + Environment.GetEnvironmentVariable(name));
    }
    File.WriteAllLines(Environment.GetEnvironmentVariable("VSCMDR_LAUNCH_CAPTURE"), lines);
  }
}
'@
Add-Type -TypeDefinition $source -OutputAssembly $env:VSCMDR_FIXTURE_EXE -OutputType ConsoleApplication
[Console]::Write([Environment]::GetFolderPath('LocalApplicationData'))
`;
  const result = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', compile], {
    env: { ...process.env, VSCMDR_FIXTURE_EXE: executable }
  });
  localAppData = result.stdout.trim();
});

after(async () => {
  if (!folder) return;
  for (const session of sessions) {
    const expectedRoot = path.join(localAppData, 'VscMdr', 'prototype');
    const relative = path.relative(expectedRoot, session);
    assert(/^session-[a-f0-9]{32}$/.test(relative) && !path.isAbsolute(relative));
    await fs.rm(session, { recursive: true, force: true });
  }
  const relative = path.relative(os.tmpdir(), folder);
  assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
  assert(path.basename(folder).startsWith('vscmdr-launch-test-'));
  await fs.rm(folder, { recursive: true, force: true });
});

test('PowerShell launcher passes a real parser check', { skip: !windows }, async () => {
  const check = "$tokens=$null; $errors=$null; [void][System.Management.Automation.Language.Parser]::ParseFile($env:VSCMDR_SCRIPT_CHECK,[ref]$tokens,[ref]$errors); if ($errors.Count) { $errors | ForEach-Object { [Console]::Error.WriteLine($_.Message) }; exit 1 }";
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', check], {
    env: { ...process.env, VSCMDR_SCRIPT_CHECK: script }
  });
});

test('launcher rejects an unrelated executable before starting a product session', { skip: !windows }, async () => {
  await assert.rejects(
    run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-CodePath', process.execPath]),
    error => /not a Microsoft VS Code installation/.test(error.stderr)
  );
});

test('launcher preserves spaced executable arguments, Unicode file paths and session isolation', { skip: !windows }, async () => {
  const source = path.join(folder, '文档 空格.MD');
  const capture = path.join(folder, 'captured.txt');
  await fs.writeFile(source, '# Source');
  const result = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
    '-CodePath', executable, '-FilePath', source], {
    env: { ...process.env, VSCMDR_LAUNCH_CAPTURE: capture, VSCODE_PORTABLE: 'inherited-portable',
      VSCODE_CODE_CACHE_PATH: 'inherited-cache', VSCODE_NLS_CONFIG: 'inherited-language-config', ELECTRON_RUN_AS_NODE: '1' }
  });
  const session = /Prototype session: ([^\r\n]+)/.exec(result.stdout)?.[1];
  assert(session, result.stdout);
  sessions.push(session);
  // The fixture is a console executable: execFile waits for it, unlike an actual GUI launch.
  const lines = (await fs.readFile(capture, 'utf8')).trimEnd().split(/\r?\n/);
  assert.equal(lines[0], '--new-window');
  assert.equal(lines[lines.indexOf('--user-data-dir') + 1], path.join(session, 'user-data'));
  assert.equal(lines[lines.indexOf('--extensions-dir') + 1], path.join(localAppData, 'VscMdr', 'prototype', 'extensions'));
  assert(lines.includes('--extensionDevelopmentPath=' + path.resolve(__dirname, '..')));
  assert(lines.includes('VSCMDR_P0_FILE=' + source));
  assert(lines.includes('VSCMDR_P0_SESSION=' + session));
  assert(lines.includes('VSCODE_PORTABLE='));
  assert(lines.includes('VSCODE_CODE_CACHE_PATH='));
  assert(lines.includes('VSCODE_NLS_CONFIG='));
  assert(lines.includes('ELECTRON_RUN_AS_NODE='));
  const settings = JSON.parse(await fs.readFile(path.join(session, 'user-data/User/settings.json'), 'utf8'));
  assert.equal(settings['files.hotExit'], 'off');
  assert.equal(settings['window.restoreWindows'], 'none');
  assert.equal(settings['workbench.editor.enablePreview'], false);
  assert.equal(settings['telemetry.telemetryLevel'], 'off');
  assert.equal(settings['workbench.editorAssociations']['*.[mM][dD]'], 'vscmdr.reader');
  assert.equal(await fs.readFile(source, 'utf8'), '# Source');
});

test('launcher refuses portable data that would override isolation', { skip: !windows }, async () => {
  const data = path.join(path.dirname(executable), 'data');
  await fs.mkdir(data);
  try {
    await assert.rejects(run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
      '-CodePath', executable]), error => /Portable VS Code data overrides/.test(error.stderr));
  } finally { await fs.rmdir(data); }
});

test('launcher refuses a directory supplied as a Markdown file', { skip: !windows }, async () => {
  const directory = path.join(folder, 'folder.md');
  await fs.mkdir(directory);
  await assert.rejects(run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
    '-CodePath', executable, '-FilePath', directory]), error => /must point to an existing/.test(error.stderr));
});
~~~~~~

### 文件 23

[tests/vscode/run.cjs](prototype/tests/vscode/run.cjs)

~~~~~~javascript
const vscode = require('vscode');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');

exports.run = async function run() {
  const source = process.env.VSCMDR_P0_FILE;
  const reportPath = process.env.VSCMDR_INTEGRATION_REPORT;
  if (!source || !reportPath) throw new Error('Integration test requires explicit source and report paths.');
  const results = [];
  const report = { vscode: vscode.version, node: process.versions.node, results };
  const wait = async (predicate, label) => {
    const deadline = Date.now() + 20_000;
    while (!predicate()) {
      if (Date.now() >= deadline) throw new Error('Timed out waiting for ' + label);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  };
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  try {
    const extension = vscode.extensions.getExtension('local-vscmdr.vscmdr-prototype');
    assert(extension, 'Prototype extension must be available');
    const api = await extension.activate();
    assert.equal(typeof api?.readers, 'function');
    const canonical = await fs.realpath(source);
    const before = hash(await fs.readFile(canonical));
    await wait(() => api.readers().some(reader => reader.path === canonical && reader.renderedVersion === 1), 'real Webview render acknowledgement');
    const reader = api.readers().find(item => item.path === canonical);
    assert(reader.headings >= 1);
    assert(reader.codeBlocks >= 1);
    assert.equal(reader.images, 1);
    assert.equal(reader.loadedResources, 1);
    results.push({ name: 'real custom editor, CSP script, Markdown DOM and local image resource', passed: true, reader });
    const readerTabs = () => vscode.window.tabGroups.all.flatMap(group => group.tabs)
      .filter(tab => tab.input instanceof vscode.TabInputCustom && tab.input.viewType === 'vscmdr.reader');
    assert.equal(readerTabs().length, 1);
    assert(!vscode.window.tabGroups.all.flatMap(group => group.tabs)
      .some(tab => tab.input instanceof vscode.TabInputText && tab.input.uri.fsPath === canonical));
    results.push({ name: 'Markdown uses a readonly custom editor without a source tab', passed: true });
    await vscode.commands.executeCommand('vscmdr.open', vscode.Uri.file(canonical));
    assert.equal(readerTabs().length, 1);
    assert.equal(api.readers()[0].contentVersion, 1);
    results.push({ name: 'reopening the same URI reuses the existing tab', passed: true });
    const second = path.join(path.dirname(reportPath), 'same-name', path.basename(canonical));
    await fs.mkdir(path.dirname(second), { recursive: true });
    await fs.writeFile(second, '# Another document\n\nA distinct path.\n');
    await vscode.commands.executeCommand('vscmdr.open', vscode.Uri.file(second));
    await wait(() => api.readers().length === 2 && api.readers().every(item => item.renderedVersion === 1), 'second document render');
    assert.equal(readerTabs().length, 2);
    assert.notEqual(api.readers()[0].path, api.readers()[1].path);
    results.push({ name: 'same filenames at different paths render as different documents', passed: true });
    assert.equal(hash(await fs.readFile(canonical)), before);
    results.push({ name: 'real source bytes are unchanged', passed: true });
    await vscode.window.tabGroups.close(readerTabs());
    await wait(() => api.readers().length === 0, 'reader disposal');
    results.push({ name: 'closing reader tabs releases every session', passed: true });
  } catch (error) {
    report.error = error instanceof Error ? error.stack : String(error);
    throw error;
  } finally {
    await fs.writeFile(reportPath, JSON.stringify(report, null, 2));
  }
};
~~~~~~

### 文件 24

[scripts/sync-doc.mjs](prototype/scripts/sync-doc.mjs)

~~~~~~javascript
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const documentPath = path.resolve(root, '..', 'VscMdr_原型开发编码方案_v0.1.md');
const marker = '## 十八 P0 完整源码附录';
const files = [
  ['package.json', 'json'], ['tsconfig.json', 'json'],
  ['src/core.ts', 'typescript'], ['scripts/build.mjs', 'javascript'],
  ['src/protocol.ts', 'typescript'], ['src/files.ts', 'typescript'],
  ['src/render-worker.ts', 'typescript'], ['src/worker-client.ts', 'typescript'],
  ['src/shell.ts', 'typescript'], ['src/extension.ts', 'typescript'],
  ['src/webview.ts', 'typescript'], ['media/reader.css', 'css'],
  ['scripts/start.ps1', 'powershell'], ['.gitignore', 'text'],
  ['tests/core.test.cjs', 'javascript'], ['examples/docs/演示 文档.md', 'markdown'],
  ['examples/关联文档.md', 'markdown'], ['src/limits.ts', 'typescript'],
  ['tests/helpers.cjs', 'javascript'], ['tests/extension.test.cjs', 'javascript'],
  ['tests/webview.test.cjs', 'javascript'], ['tests/startup.test.cjs', 'javascript'],
  ['tests/vscode/run.cjs', 'javascript'], ['scripts/sync-doc.mjs', 'javascript'],
  ['README.md', 'markdown']
];
const original = (await readFile(documentPath, 'utf8')).replace(/\r\n/g, '\n');
const markers = [...original.matchAll(/^## 十八 P0 完整源码附录$/gm)];
if (markers.length !== 1) {
  throw new Error('The coding plan must contain exactly one source appendix marker.');
}
const offset = markers[0].index;
let appendix = marker + '\n\n'
  + '以下 25 个文本文件直接取自随附工程。锁文件与二进制 PNG 随工程提供，不在附录展开；node_modules、dist、测试运行缓存和验证结果不作为源码展开。\n\n'
  + '本节由 `npm run docs:sync` 生成，使用 `npm run docs:check` 检查一致性。代码覆盖 P0 与验证工具；P1 至 P3 仍按第十三节实施。\n\n';
for (let index = 0; index < files.length; index++) {
  const [name, language] = files[index];
  const source = (await readFile(path.join(root, name), 'utf8')).replace(/\r\n/g, '\n');
  const runs = [...source.matchAll(/~{3,}/g)].map(match => match[0].length);
  const fence = '~'.repeat(Math.max(6, ...runs.map(length => length + 1)));
  const href = ['prototype', ...name.split('/')].map(encodeURIComponent).join('/');
  appendix += '### 文件 ' + String(index + 1).padStart(2, '0') + '\n\n'
    + '[' + name + '](' + href + ')\n\n' + fence + language + '\n'
    + source + (source.endsWith('\n') ? '' : '\n') + fence + '\n\n';
}
const updated = original.slice(0, offset) + appendix;
if (process.argv.includes('--check')) {
  if (original !== updated) throw new Error('Source appendix is stale. Run npm run docs:sync.');
  console.log('All ' + files.length + ' source appendix entries match the project files.');
} else {
  await writeFile(documentPath, updated, 'utf8');
  console.log('Updated ' + files.length + ' source appendix entries.');
}
~~~~~~

### 文件 25

[README.md](prototype/README.md)

~~~~~~markdown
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
~~~~~~

