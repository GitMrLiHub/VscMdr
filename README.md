# VscMdR

VscMdR 是基于本机 VS Code 的轻量 Markdown 只读阅读器。0.5.2 提供单个专用阅读窗口和多文档标签，支持大纲、查找、导航、位置记忆、偏好保存、图片查看、代码换行与复制、章节跳转、表格展开与复制，以及提示块和脚注。

## 下载与启动

[下载 VscMdR 0.5.2 Windows x64 ZIP](https://github.com/GitMrLiHub/VscMdr/releases/download/v0.5.2/VscMdR-0.5.2-win-x64.zip)。解压后运行 `VscMdR.exe`；保留发行目录中的 `extensions` 和 `defaults` 等文件，不要单独复制 EXE。

SHA-256：`193B02875D29584A7844616228D53E89FEEE22C2F97464B5926DB395761B74DC`

需要本机安装 VS Code 1.148.0 或更新版本。标题栏文件夹按钮或 Ctrl+O 可打开 Markdown，也可把文件拖到启动 EXE。支持 `.md`、`.markdown` 和 `.mkd`，包括中文及空格路径。

在项目目录中运行并把阅读数据保存在项目内：

```powershell
& './VscMdR.exe' --data-dir './data' --open './README.md'
```

使用方式和边界见 [USAGE.md](USAGE.md)。版本改动见 [CHANGELOG.md](CHANGELOG.md)。

## 功能范围

- 只读正文、标题大纲、文内查找、返回／前进、最近阅读和阅读位置恢复。
- 本地栅格图片查看；代码高亮、单块或全局换行及复制。
- 章节快速跳转；表格横向滚动、展开查看和 TSV 复制。
- Markdown 提示块、脚注、基础 HTML 和管道表格对齐。
- 默认内置简体中文语言包；联网时仅检查中文语言包更新。
- 程序基于本机 VS Code，不捆绑另一份 VS Code、Node.js、.NET 或后台协调服务。

数学公式和 Mermaid 暂不渲染。程序及 VS Code 本体不自动更新。

## 构建与关键验证

开发机需要 Node.js 22.12+、Visual Studio Build Tools 的 C++ 桌面工作负载及 Windows SDK。用户运行 ZIP 不需要这些工具。

```powershell
npm --prefix prototype ci
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1 -Zip
npm --prefix prototype test
$env:VSCMDR_TEST_CODE = 'C:/实际安装目录/Microsoft VS Code/Code.exe'
node tests/enhancements.cjs
node tests/experience.cjs
node tests/table-scroll.cjs
```

`npm test` 包含全部九个单元与集成测试文件；真实 VS Code 窗口另外由根目录 `tests/` 中的脚本检查。0.5.2 发布前完成完整代码测试和真实窗口回归；表格滚轮修复另以原生输入完成六项定向检查。发行包发布在 GitHub Releases；根目录的 `docs/` 用作本地工作文档，不纳入 GitHub 当前版本树。
