# 构建与发布双猫版

## 从源码构建

```sh
git clone https://github.com/keyu98/kurocat.git
cd kurocat
npm ci
```

| 平台 | 构建方式 |
| --- | --- |
| Windows x64 | 安装 Rust MSVC 和 Visual Studio C++ 工具，运行 `npm run tauri:build:duo`。默认输出为 `src-tauri/target/x86_64-pc-windows-msvc/release/TudouFacai.exe`。 |
| macOS Universal | 在 macOS 安装 Rust 的 `aarch64-apple-darwin` 和 `x86_64-apple-darwin` 目标，运行 `npm run tauri:build:duo:macos`。DMG 和更新包的封装见 [macOS 构建流程](../.github/workflows/duo-macos.yml)。 |

双猫版设置存放在 Windows 的 `%APPDATA%\kuro-cat-duo\settings.json` 或 macOS 的 `~/Library/Application Support/kuro-cat-duo/settings.json`。

## 维护与发布

维护范围和开发入口见 [AGENTS.md](../AGENTS.md)。双猫版通过 `v<版本>-duo` 标签发布，版本同步、双平台打包、签名和更新清单验收见 [双猫版发布指南](../.agents/skills/release-tudou-facai/SKILL.md)。图标的参考视角见 [双猫版图标记录](skins/duo-icon.md)。

macOS 发布默认使用临时签名。维护者可用 `scripts/macos-codesign.sh create-cert <仓库外的目录>` 生成稳定签名证书，并配置 GitHub Actions 的 `MACOS_SIGNING_CERT_P12_BASE64` 和 `MACOS_SIGNING_CERT_PASSWORD`。持续沿用同一张证书可减少升级后重新授权的情况。

## 应用内更新

应用启动后会检查更新，运行期间每 6 小时复查一次。更新时会校验下载文件的 SHA-256，替换原程序并重启，保留角色和设置。早于自动更新功能的版本需从发布页手动换装一次。
