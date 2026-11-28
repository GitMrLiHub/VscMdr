# VscMdr 文档核查与修订说明

核查日期 2026年11月28日  
对应版本 开发需求总纲与分步骤开发大纲 1.0 修订1

主要风险成立，首版实现改为自有只读 Webview 承载，并复用成熟 Markdown 渲染组件。原生 Preview 保留为效果比较基准和受控的复用候选，不再要求第三方扩展操控其内部面板。与此同时，不能把版本相关判断写成所有 VS Code 版本的共同事实。

本轮核查依据为官方文档和微软仓库源码；仓库 main 分支的能力不等同于任一已安装稳定版。实际 Windows、VS Code 及安装形态仍需在开发步骤 01 和 02 记录并验证，本轮没有将文档核查记作运行验收通过。

## 一 重大问题核查

### 原生预览通信与资源边界

通信风险成立。公开 Webview 通道属于面板所属扩展，`acquireVsCodeApi()` 每个会话只允许取得一次；原生预览脚本已经取得该对象。预览脚本贡献点没有为另一扩展建立独立通信通道。此处不能以“先验证有没有办法”代替可用接口设计。[Webview 官方说明](https://code.visualstudio.com/api/extension-guides/webview)，[原生预览脚本](https://github.com/microsoft/vscode/blob/main/extensions/markdown-language-features/preview-src/index.ts)

严格 CSP 下，网络连接没有默认放行；不能把本地 HTTP 或 WebSocket 当作无需修改安全策略的可用替代。单文件资源问题也有源码依据：文件不在工作区内时，原生预览加入的是文档所在目录，普通上级目录资源通常不在允许范围内。[原生预览 CSP](https://github.com/microsoft/vscode/blob/main/extensions/markdown-language-features/src/preview/documentRenderer.ts)，[本地资源根目录逻辑](https://github.com/microsoft/vscode/blob/main/extensions/markdown-language-features/src/util/resources.ts)

**修正：** 自有 `CustomReadonlyEditorProvider` 拥有自己的面板和消息通道；扩展侧解析合法相对资源并生成受限资源映射或文档缓存，Webview 只放行扩展资产和最小资源范围。保留 CSP，不给文档脚本执行权限，不开放整个磁盘或增加本地网络桥。

### 标签身份与内置路由

身份风险成立，但“原生预览一律是 TabInputWebview”需要修正。传统预览标签缺少 URI；当前源码另有 `vscode.markdown.preview.editor` 自定义编辑器贡献，不宜把传统标签形态套到全部版本。首版直接维护自有文档 URI、面板标识和会话映射，不依赖标签名称。[内置编辑器贡献](https://github.com/microsoft/vscode/blob/main/extensions/markdown-language-features/package.json)，[公开 API 类型](https://code.visualstudio.com/api/references/vscode-api#TabInputCustom)

路由风险成立，但“跨文档链接默认总是打开源码”也不准确：所核查源码的 `markdown.preview.openMarkdownLinks` 默认值为 `inPreview`。无论进入源码还是另开预览，内置路由都不自动遵守 VscMdr 的跨窗口去重。原生的打开源码入口也不能由第三方扩展可靠地全面移除。[内置配置与菜单](https://github.com/microsoft/vscode/blob/main/extensions/markdown-language-features/package.json)

**修正：** 文档链接、自有拖放和按钮全部走统一路由；工作台直接打开的候选自定义编辑器，在显示正文前完成协调去重。高级用户显式切换编辑器属于工作台逃逸边界，专用只读关联作为补充保护，不能宣称应用已控制整个工作台。

### 公式 Mermaid 与复制能力

“三者均非原生内置”不适合作为当前版本的通用结论。当前官方文档列出内置数学公式和 Mermaid；微软的内置数学扩展源码也将公式默认开启。当前预览源码还含有代码块复制按钮。它们是否存在于用户实际安装版本，需要按版本及承载类型分别检查。[Markdown 官方说明](https://code.visualstudio.com/docs/languages/markdown)，[内置数学扩展](https://github.com/microsoft/vscode/blob/main/extensions/markdown-math/package.json)，[预览复制按钮实现](https://github.com/microsoft/vscode/blob/main/extensions/markdown-language-features/preview-src/index.ts)

**修正：** 不以“没有内置能力”为理由安装多个第三方扩展。首版统一打包固定版本的 markdown-it、KaTeX、Mermaid、代码高亮组件及复制逻辑。控制样式、字体和异步布局完成时机；组件缺失即为构建或验收失败。

### 备用渲染路线的补充限制

`markdown.api.render` 确实存在，所核查实现接收字符串或内部文档形态，返回 HTML；不能据此推断它会交付完整预览页面、CSS、字体、脚本、资源授权或可取消的渲染任务。[命令实现](https://github.com/microsoft/vscode/blob/main/extensions/markdown-language-features/src/commands/renderDocument.ts)

**修正：** 将该命令放在独立兼容适配器中，按目标版本检查；默认采用可打包、可放入工作线程的成熟组件管线。自有渲染器必须显式注册插件，`extendMarkdownIt` 的内置贡献不会自动应用到另一套实例。渲染效果以样本对比验收，不承诺仅凭同名库就与原生逐像素相同。

### 查找工具栏与大纲宽度

这些问题成立。公开 Webview 选项可以启用原生查找框，但没有配套的查询词和匹配状态管理接口；不能据此承诺编程清空或刷新后重算。原生标题栏贡献也不是任意排布工具栏，原生侧栏没有通用的像素宽度设置 API。[Webview 查找选项](https://code.visualstudio.com/api/references/vscode-api#WebviewPanelOptions)，[标题栏贡献说明](https://code.visualstudio.com/api/extension-guides/webview#editor-title-actions)

**修正：** 起始页和阅读页均使用自有顶部操作区；大纲位于自有页面左侧，以 CSS 分栏控制宽度；查找使用自有组件，显式持有查询词、匹配、活动文档和版本。底部信息也在自有界面呈现，不依赖空白窗口的原生标题栏。

### 进程复杂度与退出

架构偏重的判断合理，但多窗口去重仍需一个协调主体。

**修正：** 一个 C# 项目生成单个 `VscMdr.exe`，分为短命令客户端和协调服务两种模式；不再维护启动器与 Broker 两个产品。最后一窗关闭且无待处理请求后延迟退出；新请求取消空闲退出，已进入排空阶段则要求客户端重试和重新选主。升级前确认专用服务结束，不强杀用户的其他 VS Code 进程。

## 二 遗漏项处理

| 核查项 | 处理结论与已写入的规则 |
| --- | --- |
| 拖入文件夹 | 自有阅读区和专用拖放区拒绝文件夹、混合输入及工作区文件；不递归扫描。工作台外框缺少公开的全局取消接口，明确排除其任意区域保证，并规定错误工作区检测和恢复。 |
| 拖放文件身份 | 必须验证能取得原始文件 URI；不能仅拿浏览器 File 内容生成临时文档，否则去重、位置和相对路径均失效。 |
| 后缀和批量 | 明确支持 .md、.markdown、.mkd，大小写不敏感；批量顺序排队，固定目标窗口、逐项去重和反馈，不因一项失败中断其余项。 |
| 编码 | 支持 UTF-8 与 UTF-8 BOM；失败时提供 GBK 或 GB18030 只读解码选择及文档级记忆，禁止转码回写。 |
| 超大文件和超长行 | 先检查字节规模和行长，再进入有界工作线程；可取消、超时终止并限制图表和高亮预算。保护模式明确展示限制，不以源码编辑或静默截断代替阅读。 |
| 长路径和 UNC | 建立从启动器到资源加载的全链路样本；保留 UNC authority，不把共享路径错误归一成普通盘符。受实际运行环境限制时清晰报告，不承诺所有系统配置。 |
| 底部状态 | 原总纲使用“可”，不属于遗漏必需功能；本修订具体采用只读、路径、进度、编码及异常状态，旧快照同时给出醒目标识。 |
| 大纲显示方式 | 具象化为显示或隐藏、默认展开层级、长标题换行或截断、当前章节跟随，以及宽度调节。 |
| 返回导航 | 增加窗口内有界导航历史，记录文内和跨文档跳转前位置，提供后退和前进；复用文档时仍服从全局去重。 |
| 会话与网络设置 | 列出 Hot Exit、窗口恢复、临时预览标签、遥测、应用与扩展更新配置；以目标版本 schema 确定值类型，并在读文件前实施会话守卫。 |
| 多安装探测 | 已保存明确路径优先，其后 User Stable、System Stable、其他 Stable；Insiders 只经用户选择。失败允许选择 Code.exe，不静默切换发行渠道。 |
| 升级覆盖边界 | 区分产品强制配置、用户阅读偏好和其他键；按格式版本迁移、备份和回退，不覆盖完整 settings.json 或偏好文件。 |

配置核查还需注意版本类型差异：当前官方 FAQ 的 `extensions.autoUpdate` 示例使用 `"off"`，不能机械复制旧版本的布尔值。关闭遥测不等于禁止全部网络；专用实例的更新设置也不能阻止用户从普通开发窗口更新共享 VS Code 安装。[更新设置 FAQ](https://code.visualstudio.com/docs/supporting/faq)，[扩展更新说明](https://code.visualstudio.com/docs/configure/extensions/extension-marketplace)，[遥测说明](https://code.visualstudio.com/docs/configure/telemetry)

## 三 同步修订范围

1. 分步骤开发大纲更新为 1.0 修订1，保留原文件路径，调整架构、12 个步骤、数据规则及验收矩阵，并补充输入、配置和生命周期约定。
2. 开发需求总纲更新为 1.0 修订1，将“必须直接使用原生面板”调整为“优先复用渲染技术并允许自有只读承载”，同步输入范围、返回操作和界面定义。
3. 产品构想保留早期构想背景，增加现行需求优先说明，并更新承载路线；早期全文搜索设想不重新进入开发范围。

全文搜索保持删除，重启不自动恢复标签，必需阅读功能与只读、安全、隐私要求均保留。工作台全局控制等无法由公开 API 保证的能力已明确标注边界，仍需以实际版本完成集成验证。
