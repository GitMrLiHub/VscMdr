# VscMdr 原标题栏整合说明 v0.3.2

日期：2026-11-28。适用范围：Windows x64、本机 VS Code 1.148.0 及以上版本、VscMdr 专用阅读环境。

## 1. 实现结果

将原本在阅读页面顶部占用一整行的操作移入 VS Code 窗口最上方的标题栏。保留原有文档标签、大纲、正文及底部阅读状态。

标题栏从左至右仍保留 VS Code 应用图标、折叠应用菜单和文件标题；右侧加入阅读操作，窗口最小化、最大化与关闭继续由 VS Code 管理。

| 入口 | 行为 | 快捷键 |
| --- | --- | --- |
| 文件夹 | 打开 Markdown；对话框支持多选 | Ctrl+O |
| 左箭头 | 返回文内或跨文档跳转前的位置 | Alt+Left |
| 右箭头 | 前进到下一处历史位置 | Alt+Right |
| 放大镜 | 展开当前正文的查找组件 | Ctrl+F |
| 刷新 | 重新读取当前文件 | Ctrl+R |
| 书本 | 展开 VscMdr 阅读菜单 | 鼠标或键盘操作原生工具栏 |

书本菜单包含“阅读起始页”“最近阅读”“恢复最近关闭”“阅读设置”。恢复最近关闭仍支持 Ctrl+Shift+T。命令仍可从 VS Code 命令面板查找执行。

起始页保留正文中的“打开文件”引导按钮。起始页没有当前文档时，标题栏查找、刷新和历史导航禁用。没有历史位置或关闭记录时，相应操作禁用。阅读设置及最近记录仍使用现有页面抽屉。

底部统一显示只读状态、路径、编码和进度；旧快照告警也在此显示。移除正文工具栏后，状态提示移到底部，并去掉重复的编码展示。

## 2. 使用公开接口实现

菜单通过扩展清单中的 `contributes.menus["editor/title"]` 声明，阅读菜单通过 `contributes.submenus` 声明。主操作使用 `navigation` 分组，使 VS Code 以图标按钮呈现。

专用环境设置：

~~~json
{
  "window.titleBarStyle": "custom",
  "window.menuBarVisibility": "compact",
  "window.commandCenter": false,
  "workbench.editor.editorActionsLocation": "titleBar",
  "workbench.layoutControl.enabled": false
}
~~~

`workbench.editor.editorActionsLocation` 把编辑器操作交由 VS Code 的窗口标题栏显示。因此按钮实际位于窗口标题区域，不再占据正文内工具栏或额外的标签操作行。

这里使用的是 VS Code 自带的自定义标题栏，扩展操作的具体排列、溢出菜单及窗口控件均由 VS Code 决定。VS Code 自带的应用菜单、分栏和更多操作仍可能出现；扩展不能任意重写系统菜单或禁止所有工作台操作。用户若手动将上述设置改回其他值，按钮位置也会随之变化。

实现参考：[VS Code 菜单贡献接口](https://code.visualstudio.com/api/references/contribution-points#contributes.menus)、[编辑器操作指南](https://code.visualstudio.com/api/ux-guidelines/editor-actions)及[上游标题栏实现](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/browser/parts/titlebar/titlebarPart.ts)。兼容性还通过实际 VS Code 1.148.0 运行验证。

## 3. 命令与状态处理

- 原生标题栏会向命令传入当前编辑器 URI 与编辑器组上下文。“打开”命令明确忽略这两个参数，始终显示文件选择器，避免误把按钮当作重新打开当前文件。
- `vscmdr.session` 限定专用环境；菜单还限定在 VscMdr 阅读器或起始页激活时显示，避免在普通 VS Code 窗口和其他编辑器上增加阅读按钮。
- `vscmdr.documentActive`、`vscmdr.canBack`、`vscmdr.canForward`、`vscmdr.canRestore` 驱动原生按钮与菜单的禁用状态。打开、切换、关闭标签和更新历史时重新计算。
- 查找、最近阅读和设置沿用扩展与自有只读 Webview 的 `postMessage` 通道。页面尚未完成握手时暂存操作，等待对应页面 `ready` 后投递，避免发往起始页或已销毁页面。
- 代码块复制、大纲过滤与拖动、查找框、阅读设置和告警恢复控件仍放在正文页面内，因为这些控件与当前内容直接相关。

相关源码：

| 文件 | 职责 |
| --- | --- |
| [package.json](../prototype/package.json) | 原生命令、图标、主操作与书本菜单 |
| [profile-defaults.json](../prototype/profile-defaults.json) | 专用标题栏布局 |
| [bootstrap.ts](../prototype/src/bootstrap.ts) | 命令注册、专用配置升级 |
| [reader-provider.ts](../prototype/src/reader-provider.ts) | 原生上下文状态、待投递页面操作 |
| [shell.ts](../prototype/src/ui/shell.ts) | 移除重复工具栏、底部状态与起始页按钮 |
| [main.ts](../prototype/src/ui/main.ts) | 页面操作和抽屉响应 |
| [reader.css](../prototype/media/reader.css) | 页面布局及底部状态样式 |

## 4. 安装与升级

先关闭使用目标数据目录的旧阅读窗口，再完整解压 0.3.2 发行包，使用原来的 `--data-dir` 启动：

~~~powershell
& './dist/VscMdr-0.3.2-win-x64/VscMdr.exe' --data-dir './data' --open './README.md'
~~~

首次激活将专用环境配置版本更新到 0.3.2，应用标题栏布局。阅读偏好、最近记录、编码和阅读位置继续保存在原扩展状态中。普通 VS Code 配置不参与此次升级。

启动器在部署新的扩展版本前检查该数据目录是否仍有活动阅读进程；同版本、同构建的正常打开请求继续复用窗口。保留 `--data-dir` 和对子进程设置 `VSCODE_PORTABLE` 的逻辑，原便携版 `data` 不会被接管。

没有新增运行库、独立进程、后台服务或联网依赖。发行包及运行数据继续不设体积目标或上限。

## 5. 验证与交付

执行方式：

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1 -Zip
npm --prefix prototype test
node tests/slim.cjs
node tests/portable.cjs
~~~

验证覆盖类型检查、75 项文件/渲染/模拟扩展/DOM/原生入口检查、16 项实机阅读场景及 6 项便携隔离和升级场景。新增重点是原生标题栏中的图标确实可见、没有正文重复操作条、查找和刷新、菜单中的设置和最近阅读、历史导航以及起始页的禁用状态。原生“打开”命令传参和页面未就绪时的操作投递也有回归检查。

实机自动化使用真实 VS Code 的工作台及 Webview；原生菜单带有短暂的防误触延迟，测试等待菜单完成初始化后触发菜单项。隐藏 Webview 在切换时会被销毁重建，测试重新定位当前页面。测试结果不代表已验证所有未来 VS Code 版本。

证据目录：[titlebar-20261128](verification/titlebar-20261128/)。包含 [实机场景结果](verification/titlebar-20261128/results.json)、[便携检查结果](verification/titlebar-20261128/portable-results.json)、[阅读界面截图](verification/titlebar-20261128/reader.png)及发行清单和哈希记录。

交付路径为 `dist/VscMdr-0.3.2-win-x64/` 及同名 ZIP。发行清单逐项校验资源与哈希，使用实际文件大小统计，不设置体积失败阈值。
