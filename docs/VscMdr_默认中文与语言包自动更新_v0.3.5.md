# VscMdr 默认中文与语言包自动更新 v0.3.5

日期：2026-11-28。目标：默认加载简体中文，只自动更新中文语言包；VscMdr 程序和 VS Code 本体继续手动更新。

## 使用行为

发行包内置微软官方 `ms-ceintl.vscode-language-pack-zh-hans`，固定离线版本为 `1.131.2026090407`，声明兼容 VS Code `^1.131.0`。本次使用 VS Code 1.148.0 验证。首次打开新数据目录也可直接显示中文，无需从原便携版 `data` 中读取语言包。

语言包跟随 `--data-dir` 保存；不指定时仍使用默认专用目录。启动器传入 `--locale=zh-cn`。日常 VS Code 的语言、配置与扩展不参与修改。

联网后，阅读窗口启动约 30 秒触发到期检查。检查成功后 24 小时再检查，失败约 1 小时后重试；检查时间保存在扩展状态中，重启不会重复密集请求。窗口关闭期间没有后台服务继续运行。

检查与安装固定针对上述语言包 ID，使用 VS Code 的 `workbench.extensions.installExtension` 命令及稳定版选项，不对其他扩展或程序执行更新。全局 `extensions.autoUpdate` 保持关闭，`extensions.autoCheckUpdates` 保持关闭，`update.mode` 保持 `none`。

更新失败只记录日志，当前中文界面和阅读继续可用。安装完成后的翻译在下次打开阅读窗口时应用，不主动重启当前窗口。翻译内容来自微软语言包，尚未覆盖的 VS Code 新增字符串可能暂时沿用英文。

## 离线交付与首启

- [language-pack.lock.json](../scripts/language-pack.lock.json) 固定官方来源 URL、版本、SHA-256 和允许分发的 102 个文件。
- [prepare-language-pack.ps1](../scripts/prepare-language-pack.ps1) 在构建时下载或复用缓存，校验归档后提取语言包，并生成首启语言索引模板。用户运行发行包不需要下载这份基础语言包。
- [launcher/main.cpp](../launcher/main.cpp) 只在索引不可用时复制内置语言包并生成专用目录的首启索引；已有索引指向有效安装目录时继续保留。正常重复打开不重建索引，也不覆盖已更新的版本。
- 索引采用 VS Code 1.148.0 使用的 `languagepacks.json` 结构，路径经过 JSON 转义，支持中文、空格和 Windows 反斜杠。该内部格式需要在未来扩大 VS Code 兼容范围时继续回归验证。

官方语言包使用 MIT 许可证；发行包保留原 LICENSE、第三方声明及文件。构建首次下载仅约 670 KiB；缓存位于 `.tools/language-packs`，不进入用户 Markdown 目录。发行包不捆绑 VS Code 或新增运行时，体积继续只作统计。

## 定向自动更新

[language-updates.ts](../prototype/src/language-updates.ts) 管理下一次检查时间、失败重试、并发互斥与退出清理；[bootstrap.ts](../prototype/src/bootstrap.ts) 只在确认属于 VscMdr 专用环境后启动它。

更新调用由扩展宿主发起，不经过正文 Webview，正文 CSP 无需放宽。安装、兼容性和签名验证由 VS Code 处理。自动化界面测试关闭外部更新请求，调度及失败行为通过独立测试验证。

此更新机制不包含 VscMdr 自更新、VS Code 本体更新、其他扩展自动更新或常驻托盘服务。

## 验证

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1 -Zip
npm --prefix prototype test
node tests/locale.cjs
node tests/portable.cjs
~~~

82 项自动检查包含启动延迟、定向更新、成功间隔、失败重试、持久化、并发、时钟变化和销毁后的行为。中文实机检查覆盖新中文数据路径首次启动、原生控件汉化、菜单操作、全局更新关闭、热打开和新语言包状态保留。语言包状态保留测试在临时目录中模拟已完成更新的本地版本，不宣称线上发布了该测试版本。

中文界面结果与截图见 [locale-20261128](verification/locale-20261128/)。便携隔离检查另验证原 VS Code 相邻 `data` 未被改写。

参考：[官方简体中文语言包](https://marketplace.visualstudio.com/items?itemName=MS-CEINTL.vscode-language-pack-zh-hans)、[VS Code 显示语言与 locale 参数](https://code.visualstudio.com/docs/configure/locales)、[内置扩展安装命令](https://code.visualstudio.com/api/references/commands)。
