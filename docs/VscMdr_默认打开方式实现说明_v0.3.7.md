# VscMdr 0.3.7 默认打开方式实现说明

日期：2026-11-28。

## 使用方法

1. 关闭旧阅读窗口，从完整解压的 0.3.7 发行目录启动 VscMdr。
2. 点击标题栏齿轮菜单中的 **设为默认打开方式…**。起始页与已打开文档都提供这个入口。
3. Windows 设置打开后，选择 VscMdr，将 `.md`、`.markdown`、`.mkd` 分别设为由它打开。
4. 回到资源管理器双击 Markdown，文件会进入 VscMdr，并沿用登记时阅读窗口使用的数据目录。

菜单操作会登记当前用户的文件关联、默认应用能力信息及 VscMdr 快捷方式，不需要管理员权限。Windows 11 的受支持版本可以直接进入 VscMdr 的默认应用设置页；较旧系统可能进入默认应用首页，可按后缀选择。

命令行入口：

```powershell
# 登记并打开 Windows 默认应用设置
& './dist/VscMdr-0.3.7-win-x64/VscMdr.exe' --data-dir './data' --set-default

# 只登记为可选应用，并创建快捷方式
& './dist/VscMdr-0.3.7-win-x64/VscMdr.exe' --data-dir './data' --register-user

# 移除属于此发行路径和数据目录的登记
& './dist/VscMdr-0.3.7-win-x64/VscMdr.exe' --data-dir './data' --unregister-user
```

Windows 负责最终的默认应用选择。程序显示“已注册”后，仍需在系统设置中确认；它不会将登记成功报告为已经改变默认程序，也不会直接修改 `UserChoice`。入口与系统设置行为依据 [微软默认应用设置说明](https://learn.microsoft.com/en-us/windows/apps/develop/launch/launch-default-apps-settings)。

## 实现

- [`prototype/package.json`](../prototype/package.json)：加入 `vscmdr.registerDefault` 命令及齿轮子菜单，只在专用阅读会话中启用。
- [`prototype/src/bootstrap.ts`](../prototype/src/bootstrap.ts)：处理菜单命令，校验专用窗口，显示登记结果或错误。
- [`prototype/src/system-integration.ts`](../prototype/src/system-integration.ts)：校验启动器路径，以 `execFile` 参数数组运行原生入口，传入当前数据目录；不经过命令 shell，设置超时，支持中文和空格路径。
- [`launcher/main.cpp`](../launcher/main.cpp)：子进程环境中传递实际 `VSCMDR_LAUNCHER_PATH`，替换父进程遗留的同名值；新增 `--set-default`，复用注册逻辑并打开系统设置。

注册只写当前用户的以下位置：

| 位置 | 用途 |
| --- | --- |
| `HKCU\Software\Classes\VscMdr.Markdown` | 只读阅读器名称、图标、打开命令及多选方式。 |
| `HKCU\Software\Classes\.<后缀>\OpenWithProgids` | 为三种后缀添加 VscMdr 候选项。 |
| `HKCU\Software\VscMdr\Capabilities` | 应用名称、描述、图标，以及三种后缀对应的 ProgID。 |
| `HKCU\Software\RegisteredApplications\VscMdr` | 将 VscMdr 登记为 Windows 默认应用设置中的可选程序。 |

能力登记遵循 [Microsoft Default Programs 文档](https://learn.microsoft.com/en-us/windows/win32/shell/default-programs)。打开命令包含登记时的 EXE 绝对路径及 `--data-dir`，对路径和 `%1` 分别加引号。该命令沿用已有本地路径与只读入口校验。

系统设置地址优先使用 `ms-settings:defaultapps?registeredAppUser=VscMdr`，调用失败时再尝试通用默认应用页；如果系统设置不可用，显示已完成登记及手动进入设置的方法。

同一个 Windows 用户使用一个稳定的 `VscMdr.Markdown` ProgID。再次登记会更新发行目录和数据目录；以后双击文件沿用最近一次登记。旧发行目录或错误数据目录的卸载命令不能移除新登记。快捷方式移除也同时比对 EXE 和参数。移除登记不会自动恢复用户之前选择的其他默认应用。

## 验证

- 类型检查、原生编译与发行检查通过。
- 单元与边界测试：101 项中 100 通过、1 跳过、0 失败。新增覆盖菜单命令调用、当前数据目录传递、普通 VS Code 拒绝、启动器缺失/移动、原生失败反馈；跳过的是此前已有的文件符号链接权限场景。
- 原生注册表回归：8 项通过。在 HKCU 下创建独立临时子键，将它作为注册逻辑的根句柄，执行真实注册表读写，检查能力信息、三种后缀、中文路径、引号、重复登记、旧版/错误数据目录保护、卸载及环境传递。测试后移除自己的临时子键，不改实际文件默认程序。
- 完整阅读实机回归：18 项通过。实际 VS Code 窗口确认文档页和起始页都有可用的“设为默认打开方式…”菜单，并回归文件打开、查找、大纲、编码、刷新、旧快照、重启和持久化。
- 发行包仍为 117 个文件，没有新增运行时、服务或第三方依赖。原生测试 EXE 仅位于开发构建目录，不进入发行包。

证据位于 [`verification/v0.3.7`](verification/v0.3.7)，包括菜单截图、各项结果、发行清单及压缩包哈希。自动化测试不替用户点击 Windows 默认应用的最终确认，因此不将上述测试描述为“本机默认程序已经更改”。

开发者复测：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1 -Zip
npm --prefix prototype test
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/build-launcher.ps1 -TestRegistration
$env:VSCMDR_TEST_CODE = 'C:/实际目录/Microsoft VS Code/Code.exe'
node tests/slim.cjs
```

现有阅读偏好、中文语言包更新策略及布局配置版本均保持不变。
