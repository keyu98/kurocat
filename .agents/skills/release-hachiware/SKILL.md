---
name: release-hachiware
description: 准备、打包、发布和验收 kurocat 仓库的「小八版」（Chiikawa 小八桌宠），适用于 Windows x64、macOS Universal、v*-hachiware 标签、GitHub Releases 更新清单和 chiikawa-hachiware 分发站同步。
---

# 发布小八版

在 `kurocat` 仓库根目录执行发布步骤。确认发布目标为 `keyu98/kurocat` 的小八版发行线（下载资产和更新清单都在这个仓库）。先检查工作区及最近的小八版标签，保留用户本地文件。特别检查同一个版本的标签和 Release 是否已经存在。

## 准备版本

1. 将小八版的三段式版本同步到 `package.json`、`package-lock.json` 的根和根包条目、`src-tauri/Cargo.toml` 及 `src-tauri/Cargo.lock` 的 `kuro-cat-pet` 条目。`src-tauri/tauri.hachiware.json` 通过 `../package.json` 读取打包版本，Rust 更新器读取 Cargo 版本；发布工作流会校验三者一致。
2. 运行 `npm run build:hachiware`、`npm run test:hachiware:browser` 和 `cargo test --locked --manifest-path src-tauri/Cargo.toml --features hachiware-only --lib`。按改动重测真实桌宠的交互。Windows 构建用 x64 Node、MSVC Rust 和 Visual Studio C++ 工具。
3. 用户只要本地包时，通过 `npm run tauri:build:hachiware` 构建 Windows 便携版（`--no-bundle --no-sign`，输出 `KuroCatHachiware.exe`），交付实际生成的路径。macOS 在 macOS runner 上通过 `npm run tauri:build:hachiware:macos` 构建 Universal App，DMG 和更新压缩包的打包、ad hoc 签名与架构校验流程以 `.github/workflows/hachiware-release.yml` 和 `scripts/macos-codesign.sh` 为准，Bundle ID 为 `com.kurocat.hachiware`。

## 发布到 GitHub

用户授权公开发布时，确认准备好的提交包含小八构建和发布工作流，然后为该提交推送 `v<版本>-hachiware` 标签。`.github/workflows/hachiware-release.yml` 会校验 package 版本与 Cargo 版本一致、标签名匹配，分别构建 Windows x64 便携版和 macOS Universal 包，并在附件上传完成后公开 Release（标题为「KuroCat 小八版 v<版本>」，不标记 latest）。已有标签或 Release 时先检查产物及 CI 状态，恢复失败步骤时保留已经公开的附件和标签。

等待 **Build KuroCat Hachiware** 构建完成。确认 Release 的 Windows 便携 EXE、macOS DMG、macOS `.app.tar.gz` 和 `KuroCatHachiware-update.json` 四个附件都存在，文件名分别为 `KuroCatHachiware-Windows-x64-v<版本>.exe`、`KuroCatHachiware-macOS-universal-v<版本>.dmg`、`KuroCatHachiware-macOS-universal-v<版本>.app.tar.gz`。更新器按精确文件名匹配 Windows EXE 和 macOS `.app.tar.gz`，并校验 SHA-256；清单由 `scripts/write-hachiware-update-manifest.py` 生成。工作流在本标签是当前最新小八版时，还会把清单同步到 `hachiware-updates` 预发布作为固定更新源。

## 验证更新入口

- `https://github.com/keyu98/kurocat/releases/download/hachiware-updates/KuroCatHachiware-update.json` 应公开返回 `200`，`tag_name` 报告本次标签。核对清单中两个更新包的下载 URL、大小和 SHA-256 与实际 Release 附件一致。GitHub API 限流时桌宠从这份固定地址读取清单，只匹配 `-hachiware` 标签。
- 用带自动更新功能的旧版检查新版本，有条件时实际点击更新并确认重启后的版本和配置。报告实测的平台、Release 链接和任何待验证项目。

## 同步分发站

Release 公开后，同步更新独立分发仓库 [keyu98/chiikawa-hachiware](https://github.com/keyu98/chiikawa-hachiware) 的 `index.html` 中 `RELEASES` 数据（版本列表手动维护，不要遗漏）：

1. 把新版本对象放在 `RELEASES` 数组最前面，填写 `version`（如 `v5.1.9`）、`tag`（`v<版本>-hachiware`）、`date`（YYYY-MM-DD）、`notes`（精简中文更新说明）和 `assets`（按钮文案 `name`、资产文件名 `file`、大小 `size`）。
2. 把上一个版本的 `latest` 改为 `false`，新版本为 `true`。资产文件名沿用 `KuroCatHachiware-Windows-x64-v<版本>.exe` 等命名规律，命名不变时下载链接无需改动。
3. push 到该仓库 `main`（Pages 自动部署），确认 Deploy GitHub Pages 工作流成功后访问 https://kyle-z.com/chiikawa-hachiware/ 验证新版本卡片显示正确，并抽查新版本的下载按钮地址返回 200。
