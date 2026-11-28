# VscMdr 旧工具栏残留修复说明 v0.3.3

日期：2026-11-28。

## 问题与原因

用户看到的是正文页面内的整排“VscMdr、打开文件、后退、前进、最近阅读、恢复关闭、设置、只读阅读”。这排内容来自旧版阅读页面的 `<header>`。它与 VS Code 的文件路径、编辑器类型栏不是同一个控件。

0.3.2 的源码和发行包已经删除该 `<header>`。但旧数据目录中的 `extensions/extensions.json` 仍登记 0.3.1，启动器只复制新版本的扩展目录，未使 VS Code 更新该登记，因此复制完成并不等于实际加载了新版本。

现场核查确认默认专用数据目录同时有 0.3.1 和 0.3.2 两个扩展目录，登记项仍指向 0.3.1。旧版打包文件包含 `<header>` 和 `settings-open`，0.3.2 打包文件均已移除。

VS Code 在默认配置的扩展登记不存在时会扫描扩展目录并初始化登记。实现依据见[上游扫描服务](https://github.com/microsoft/vscode/blob/main/src/vs/platform/extensionManagement/common/extensionsScannerService.ts)和[配置扩展登记服务](https://github.com/microsoft/vscode/blob/main/src/vs/platform/extensionManagement/common/extensionsProfileScannerService.ts)。此处的内部登记行为使用 VS Code 1.148.0 实机验证，后续支持新版本时应保留升级回归。

## 修复

1. 部署新构建前，检查该专用数据目录下的阅读进程已经退出。
2. 复制新版扩展；已复制但尚未完成登记更新时可以重试。
3. 将专用目录内的 `extensions/extensions.json` 及可能存在的旧 `user-data/User/extensions.json` 移到同目录的 `.vscmdr-backup` 备份文件。
4. 写入 `extension-ready.id`，记录本次已经完成部署和登记更新准备的构建。
5. 正常启动 VS Code，由其重新初始化扩展登记并加载新版。后续同一构建的打开请求直接复用，不反复重建登记。

只处理本次 `--data-dir` 指定或默认的 VscMdr 专用目录。不会操作原便携版 VS Code 的 `data`、Markdown 文件或保存阅读偏好的扩展状态。旧扩展目录和旧登记备份保留，便于核查。

阅读界面继续使用 0.3.2 已实现的原生标题栏按钮与书本菜单。文件标签、正文大纲、查找组件、设置抽屉和底部状态保留。此次不把 Markdown 文档自身的标题当作工具栏删除，也不以隐藏路径栏来代替修复旧扩展加载。

开发启动脚本还修复了 Windows PowerShell 对 GUI 子系统 EXE 的等待问题：等待启动器退出后再读取退出码，避免实际已保存 VS Code 路径却误报“Cannot save the selected VS Code path”。已通过本机便携版 VS Code、项目 `data` 目录实际打开 README 验证。

## 使用

先关闭旧 VscMdr 阅读窗口，再从项目根目录执行：

~~~powershell
& './dist/VscMdr-0.3.3-win-x64/VscMdr.exe' --data-dir './data' --open './README.md'
~~~

若原来使用其他数据目录，应继续传入原来的 `--data-dir`。未指定参数的默认环境继续省略该参数即可。旧快捷方式或 Windows 文件关联如果指向旧发行目录，需要改用新程序或由新程序重新登记。不要删除专用数据来解决这个问题。

## 验证

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1 -Zip
npm --prefix prototype test
node tests/header.cjs
~~~

专项回归从真实 0.3.1 数据目录开始，先打开 README 并保存阅读偏好，再验证未修复的 0.3.2 仍加载旧工具栏，随后升级到 0.3.3。检查登记版本、旧登记备份、正文旧工具栏消失、原生按钮和菜单、偏好保留、重启起始页、新数据目录和源文件哈希。

结果与修复前后截图保存在 [header-20261128](verification/header-20261128/) 中。主要改动位于 [launcher/main.cpp](../launcher/main.cpp) 的 `RefreshExtensionRegistry` 和 `Prepare`。源码中已经删除的页面工具栏仍由 [ui/shell.ts](../prototype/src/ui/shell.ts) 管理。

验证结果：类型检查与 75 项自动检查通过；8 项实机升级回归通过，其中包括未修复版本的复现场景。发行包资源与哈希检查通过。
