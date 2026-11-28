# VscMdr 0.3.1 便携数据目录兼容说明

日期：2026年11月28日。此版本支持复用已有便携 VS Code，并通过参数将 VscMdr 的配置、扩展和阅读状态保存在项目目录。

## 1. 直接使用

在项目根目录执行：

```powershell
& './dist/VscMdr-0.3.1-win-x64/VscMdr.exe' --data-dir './data' --open './README.md'
```

首次找不到合适的 VS Code 时会显示程序选择对话框，也可同时指定便携版：

```powershell
& './dist/VscMdr-0.3.1-win-x64/VscMdr.exe' --code 'D:/Apps/VSCode/Code.exe' --data-dir './data' --open './README.md'
```

`--data-dir` 为 VscMdr 新增参数。相对路径按调用终端的当前目录解析，进入 VS Code 前转换为绝对路径；支持中文和空格。程序需为本地 Microsoft VS Code 1.148.0 或更新版本。

项目开发脚本也支持 `-DataDirectory`，未指定时使用项目根目录的 `data`。直接运行 EXE 且省略 `--data-dir` 时继续使用 `%LOCALAPPDATA%/VscMdr/slim`。

## 2. 数据目录

以 `--data-dir D:/Codes/vscmd/data` 为例：

```text
D:/Codes/vscmd/data/
  user-data/             VS Code 配置、缓存、阅读状态
  extensions/            VscMdr 阅读扩展
  code-path.txt          保存选择的 Code.exe
  active.pid             扩展运行标记，仅用于升级保护
  shared-data/           部分 VS Code 版本生成的共享状态
  argv.json              VS Code 可能生成的运行配置
```

`data` 已加入项目忽略规则，不进入源码提交或发行包。阅读文档可以位于其他本地目录；资源链接仍按文档真实位置解析。

使用同一数据目录会复用对应阅读窗口并保留设置、位置和最近阅读。显式选择不同目录表示使用互相隔离的阅读环境；不做跨目录的全局去重。

数据目录不可写、使用网络路径或经过目录链接时会报错，不静默改用原便携版的数据目录。

## 3. 隔离原理

VS Code 便携模式的 `data` 会覆盖普通 `--user-data-dir` 和 `--extensions-dir` 参数。[官方便携模式说明](https://code.visualstudio.com/docs/setup/portable)

启动源码中的 `configurePortable()` 优先采用环境变量 `VSCODE_PORTABLE`。VscMdr 为启动的子进程显式设置：

```text
VSCODE_PORTABLE=<指定的数据根目录>
VSCMDR_PROFILE_ROOT=<同一数据根目录>
--user-data-dir <指定的数据根目录>/user-data
--extensions-dir <指定的数据根目录>/extensions
```

便携版据此选择指定的根目录。未启用便携模式的安装则继续使用显式 CLI 目录。原 Code.exe 旁的 `data` 保留，不用改名、移动、复制或删除；VscMdr 不加载其中的设置、扩展和历史。

环境块只属于本次子进程，不调用系统环境变量设置接口，不改变调用终端的环境变量。扩展会核对实际 `globalStorageUri` 是否归属于指定目录，防止错误地把其他环境当作阅读器专用环境。[VS Code 启动源码](https://github.com/microsoft/vscode/blob/main/src/bootstrap-node.ts)

`VSCODE_PORTABLE` 属于启动实现采用的环境变量，本轮结合源码和 VS Code 1.148.0 实机验证；不把结果推定为所有历史或未来版本均已验证。

## 4. 旧版迁移与已有配置

同一根目录内，若只存在 0.3.0 的 `code-user-data`，启动器会在确认阅读扩展已退出后，将该目录迁移为 `user-data`，保留原设置和扩展状态。若目标已存在则不覆盖，不合并两份环境。

选择全新的 `--data-dir` 时使用新的阅读环境，不自动导入旧目录或原便携 VS Code 的数据。0.2.0 SQLite 状态仍不自动转换。

已有目录可能缺少阅读器的编辑器关联。0.3.1 默认贡献只读 Markdown 编辑器，并在专用环境初始化后，将已经打开的未修改 Markdown 源标签切换到只读阅读。不会关闭带未保存修改的源码标签。

## 5. 快捷方式和打开方式

要让资源管理器双击和快捷方式使用项目内数据，可执行：

```powershell
& './dist/VscMdr-0.3.1-win-x64/VscMdr.exe' --data-dir 'D:/Codes/vscmd/data' --register-user
```

登记的命令和快捷方式会携带绝对数据目录。移除时使用相同的目录参数及 `--unregister-user`。这些操作由用户显式运行，不强制设置 Windows 默认应用。

## 6. 修改位置

| 文件 | 调整 |
| --- | --- |
| [launcher/main.cpp](../launcher/main.cpp) | 新增参数、子进程环境覆盖、便携版允许、旧目录迁移，快捷方式保留参数。 |
| [bootstrap.ts](../prototype/src/bootstrap.ts) | 识别指定根目录、核对实际存储位置，补齐已有配置的只读路由。 |
| [package.json](../prototype/package.json) | 版本 0.3.1，默认只读 Markdown 编辑器。 |
| [start.ps1](../prototype/scripts/start.ps1) | `-DataDirectory` 与项目默认 `data`。 |
| [portable.cjs](../tests/portable.cjs) | 真实便携模式对照、数据隔离、重启及迁移检查。 |

## 7. 验证记录

Windows x64、VS Code 1.148.0 下，72 项自动检查通过。本轮另完成 6 项真实便携模式检查：

1. 对照启动证明：原生 CLI 目录参数会被相邻便携 `data` 覆盖。
2. VscMdr 的 `--data-dir` 正确选择项目内中文、空格目录，实际渲染 Markdown 和上级目录图片。
3. 自定义目录的偏好和最近阅读在重启后保留。
4. 使用前后，测试用原便携 `data` 的完整文件清单、长度与 SHA-256 一致。
5. 旧目录迁移保留用户设置；缺少关联的已有环境进入只读阅读。
6. 使用真实 0.3.0 程序保存的阅读字号，在升级到 0.3.1 后保留。

结果见 [便携实机记录](verification/portable-20261128/portable-results.json)、[原目录哈希对照](verification/portable-20261128/original-data-hashes.json)、[自动检查日志](verification/portable-20261128/unit-tests.txt)。

测试使用独立的便携版副本，复用不可变程序文件，不复制用户原有数据。成功后关闭并清理自己创建的环境。Windows 打开方式和快捷方式已实现参数传递，本轮没有修改用户默认应用进行实机验证。

以上证据不替代其他 VS Code 版本、Windows 11 或特殊挂载的兼容性验证。体积继续只统计，不设限制。
