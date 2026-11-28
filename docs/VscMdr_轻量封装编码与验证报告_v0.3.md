# VscMdr 0.3.0 轻量封装编码与验证报告

日期：2026年11月28日。当前交付形态为 Windows x64 原生启动器、一个专用阅读窗口和多文档标签。

用户最新要求为“体积目标不设限”。构建只统计大小，`release.json` 中 `sizeLimit` 为 `null`；防止异常文档卡死的输入、解析和状态记录限额继续保留。

## 1. 已完成的架构调整

| 部分 | 0.3.0 实现 |
| --- | --- |
| 启动器 | [main.cpp](../launcher/main.cpp)，Win32/C++、静态链接必要的 C/C++ 运行库代码，提交请求后退出。 |
| 本机环境 | 继续使用已有 VS Code，固定专用 user-data-dir 和 extensions-dir；不携带另一个 VS Code。 |
| 打开路由 | 原生 VS Code CLI `--reuse-window`，只读编辑器关联直接承接文件，扩展内按规范路径去重。 |
| 阅读状态 | [reading-state.ts](../prototype/src/reading-state.ts)，使用 VS Code `globalState`；保留偏好、位置、编码、最近阅读和最近关闭。 |
| 阅读宿主 | [reader-provider.ts](../prototype/src/reader-provider.ts)，保留大纲、查找、导航、刷新、快照和资源检查。 |
| 渲染 | 沿用成熟 Markdown 组件和可终止 Worker；单窗口队列限制并发，不分发 Node.js。 |
| 图片 | 有界本地读取和数据 URI，不使用持续增长的图片磁盘缓存或资源协调服务。 |
| 发布 | [package.ps1](../scripts/package.ps1)、[check-package.mjs](../scripts/check-package.mjs)，白名单、系统 DLL、资源哈希和实际大小检查。 |

已移除正式源码中的 C# Host、NuGet/.NET SDK 约束、SQLite 驱动、命名管道、Broker、租约、心跳、重登、跨窗口路由、全局资源缓存、远程 I/O 辅助进程及专用拖放窗口。

旧源文件在 [0.2.0 历史源码归档](history/VscMdr-0.2-retired-source.zip) 中保留；旧方案和报告中的已退出源码链接指向该归档。归档不进入用户发行包，旧源码附录停止自动同步。

## 2. 保留的阅读能力

- `.md`、`.markdown`、`.mkd`，中文、空格路径，窗内多选、命令行及拖文件到 EXE。
- 同窗多标签、同路径去重、不同目录同名文件独立显示。
- 基础 Markdown、表格、只读任务列表、安全 HTML、代码高亮和复制、本地栅格图片及合法 `../`。
- 大纲折叠、过滤、滚动章节跟随；正文查找、高亮、计数和逐项定位。
- 文内及跨 Markdown 文档跳转、后退和前进，网站进入系统浏览器。
- 字体、字号、主题、行高、正文宽度与大纲偏好，位置、最近阅读和最近关闭保存。
- 外部修改刷新、可见正文旧快照、UTF-8/BOM、GBK 和 GB18030 重试、大文件保护与取消。

数学公式、Mermaid、文档库与全文索引继续不启用。多阅读窗口、跨窗口去重和同步、硬链接身份合并、UNC、专用拖放与外部 `--fragment` 参数退出当前支持范围。

旧 SQLite 阅读记录不自动导入，原文件保留。轻量版使用新的状态空间。隐藏标签只保留有限数量的完整快照，已释放的标签重新激活时从真实路径读取。

## 3. 构建与产物

```powershell
npm --prefix prototype ci
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1 -Zip
```

产物：

- `dist/VscMdr-0.3.0-win-x64/VscMdr.exe`
- `dist/VscMdr-0.3.0-win-x64.zip`

本轮发布目录约 **1.46 MiB**，ZIP 约 **0.56 MiB**。相较 0.2.0 的 121.50 MiB 解压目录，产品增量明显减少；这些数字是记录，不是验收上限。精确长度和哈希见 [产物记录](verification/slim-20261128/artifacts.json)。

EXE 为原生 x64 PE，没有 CLR 头，导入依赖为 USER32、SHELL32、ole32、ADVAPI32、COMDLG32、VERSION 和 KERNEL32，均来自 Windows。发布包不含 .NET、SQLite、Node、Electron、VC++ 运行库 DLL、开发依赖或调试映射。

首次启动把阅读扩展部署到产品的可写目录，同一构建不重复复制。`active.pid` 只用于检查扩展文件是否仍在使用；其中记录 PID 和近似启动时间，启动器结合系统进程创建时间防止 PID 重用误判。它不参与文件路由，没有后台进程或心跳。

## 4. 验证结果与证据

验证环境：Windows 10 x64、VS Code 1.148.0。单元检查使用开发 Node；真实阅读运行在 VS Code 的扩展宿主和 Chromium 中。

```powershell
npm --prefix prototype test
$env:VSCMDR_TEST_CODE = 'C:/实际目录/Microsoft VS Code/Code.exe'
node tests/slim.cjs
node scripts/check-package.mjs dist/VscMdr-0.3.0-win-x64
```

单元、Worker、模拟宿主、DOM 和原生入口拒绝检查共 **72 项通过**，日志见 [自动检查记录](verification/slim-20261128/unit-tests.txt)。本轮更新了持久化测试，检查 VS Code 存储、损坏状态保留、记录数量限制及写入失败重试；不再将已删除的服务协议和数据库测试算入当前版本。

真实窗口检查覆盖普通 VS Code 与阅读器并行、文件直达只读正文、父目录图片、真实浏览器查找、大纲、偏好 CSS、原子刷新、跨文档前进后退、同名文档和重复打开、活动扩展升级阻止、GBK 重试、删除恢复、关闭重开位置、20 次连续启动、重启空起始页及源文件哈希。

完整实机检查 **15 项通过**，逐项结果见 [实机结果 JSON](verification/slim-20261128/results.json)，界面见 [截图](verification/slim-20261128/reader.png)。最后移除未使用的身份字段和资源返回值、收敛关闭任务的内存保留后，重新构建、执行 72 项自动检查，并针对最终发行包通过了 [3 项启动与资源复查](verification/slim-20261128/smoke-results.json)。

这些结果只代表所列环境和场景；不替代 Windows 11、其他 VS Code 版本、无障碍与长时间性能验证。系统打开方式和快捷方式使用原生接口实现，本轮没有改动用户实际默认应用来完成验证。

## 5. 工作目录清理状态

正式源码与发布依赖已删除旧 Host 路线，SDK 和旧编译缓存不被新构建引用。

旧 `.tools/dotnet`、SDK ZIP、`host/bin`、`host/obj` 和历次验证目录的删除命令被自动审批拒绝；工具只返回 `blocked by policy`，没有提供更具体原因，因此本轮未实际删除这些生成目录。

已提供 [清理脚本](../scripts/clean-legacy.ps1)，并完成默认预览。它先核对路径归属、目录链接和活动进程，默认仅列出可清理项；人工核对后可运行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/clean-legacy.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/clean-legacy.ps1 -Execute
```

脚本排除用户阅读状态和实机验证用的 VS Code 程序。新实机测试使用系统临时目录，成功后清理自己的窗口和文件。旧包可作为回退保留；不要把整个旧工作目录当作新发行包分发。

## 6. 使用和后续边界

完整操作见 [使用说明](../USAGE.md)。可直接执行：

```powershell
& './dist/VscMdr-0.3.0-win-x64/VscMdr.exe' --open './README.md'
```

VS Code 仍承担进程、内存和自身缓存成本；本次减少的是额外运行环境与协调基础设施，不把发行目录大小等同于运行内存。

升级前关闭阅读窗口；必要时重新登记打开方式。阅读偏好在专用配置内保留，旧 SQLite 不自动转换。UNC、特殊网络挂载和用户通过原生工作台额外开窗的行为按使用说明的边界处理。
