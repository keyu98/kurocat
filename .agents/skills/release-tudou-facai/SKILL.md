---
name: release-tudou-facai
description: 准备、打包、发布和验收 kurocat 仓库的「土豆和发财」双猫版，适用于 Windows x64、macOS Universal、v*-duo 标签和 GitHub Releases 自动更新清单。
---

# 发布土豆和发财双猫版

在 `kurocat` 仓库根目录执行发布步骤。确认发布目标为 `keyu98/kurocat`。先检查工作区及最近的双猫版标签，保留用户本地文件。特别检查同一个版本的标签和 Release 是否已经存在。

## 准备版本

1. 将双猫版的三段式版本同步到 `package.json`、`package-lock.json` 的根和根包条目、`src-tauri/Cargo.toml` 及 `src-tauri/Cargo.lock` 的 `kuro-cat-pet` 条目。`src-tauri/tauri.duo.json` 通过 `../package.json` 读取打包版本，Rust 更新器读取 Cargo 版本。
2. 运行 `npm run build:duo`、`npm run test:duo:browser` 和 `cargo test --locked --manifest-path src-tauri/Cargo.toml --features duo --lib`。按改动重测真实桌宠的交互。Windows 构建用 x64 Node、MSVC Rust 和 Visual Studio C++ 工具。仓库如有忽略的 `.tooling/build-duo.cmd`，可先检查它对应当前检出再用。
3. 用户只要本地包时，通过 `npm run tauri:build:duo` 构建 Windows 便携版，交付实际生成的 `TudouFacai.exe` 路径。macOS 在 macOS runner 上通过 `npm run tauri:build:duo:macos` 构建，DMG 和更新压缩包的签名、架构与打包流程以 `.github/workflows/duo-macos.yml` 为准。

## 发布到 GitHub

用户授权公开发布时，确认准备好的提交包含双猫构建和发布工作流，然后为该提交推送 `v<版本>-duo` 标签。`.github/workflows/duo-release.yml` 会校验版本，分别构建 Windows 和 macOS，并在附件上传完成后公开 Release。已有标签或 Release 时先检查产物及 CI 状态，恢复失败步骤时保留已经公开的附件和标签。

等待 **Publish Tudou and Facai** 构建完成。确认 Release 的 Windows 便携 EXE、macOS DMG、macOS `.app.tar.gz` 和 `TudouFacai-update.json` 四个附件都存在。更新器按精确文件名匹配 `TudouFacai-Windows-x64-v<版本>.exe` 和 `TudouFacai-macOS-universal-v<版本>.app.tar.gz`，并校验 SHA-256。macOS 压缩包内是 `土豆和发财.app`，Bundle ID 为 `com.kurocat.duo`。配置了稳定签名证书时，沿用现有 `MACOS_SIGNING_CERT_P12_BASE64` 和 `MACOS_SIGNING_CERT_PASSWORD`。

## 验证更新入口

- `https://github.com/keyu98/kurocat/releases/latest/download/TudouFacai-update.json` 应公开返回 `200`，并报告本次标签。核对清单中的下载 URL、大小和 SHA-256 与实际 Release 附件一致。GitHub API 限流时桌宠会使用这份清单。
- 用带自动更新功能的旧版检查新版本，有条件时实际点击更新并确认重启后的版本和配置。报告实测的平台、Release 链接和任何待验证项目。
- 用户只要求补传清单时，使用现有标签和已发布附件的校验值生成 JSON，通过 `gh release upload <标签> <清单路径> --repo keyu98/kurocat` 上传。清单格式以发布工作流为准。命令行未登录时，可以用已授权的 Git Credential Manager 凭据在单个进程内运行 `gh`，保持凭据留在进程内。完成后读回备用网址核对内容。
