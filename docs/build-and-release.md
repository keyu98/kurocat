# 构建与发布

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

## KuroCat 小八版

小八版的网页构建模式为 `hachiware`，Rust feature 为 `hachiware-only`。应用只提供小八一个角色，支持打字、逗猫棒、钓鱼与鱼篓、边缘探头、OBS 和隐私保护。

| 用途 | 命令或配置 |
| --- | --- |
| 编译前端 | `npm run build:hachiware`，输出到 `dist-hachiware` |
| 浏览器回归 | `npm run test:hachiware:browser` |
| Rust 单测 | `cargo test --locked --manifest-path src-tauri/Cargo.toml --features hachiware-only --lib` |
| Windows x64 便携包 | `npm run tauri:build:hachiware`，输出 `KuroCatHachiware.exe` |
| macOS Universal | `npm run tauri:build:hachiware:macos`，输出 `KuroCat 小八版.app` |

设置保存在 Windows 的 `%APPDATA%\kuro-cat-hachiware\settings.json` 或 macOS 的 `~/Library/Application Support/kuro-cat-hachiware/settings.json`。开机自启也单独登记。OBS 默认地址为 `http://127.0.0.1:27422/obs`，可在 OBS 设置中查看当前地址。

[小八构建流程](../.github/workflows/hachiware-release.yml)支持手动构建测试包。经授权发布时使用 `v<版本>-hachiware` 标签，流程生成带版本号的 Windows EXE、macOS DMG、更新归档和 `KuroCatHachiware-update.json`。GitHub API 查询失败时，小八版从固定的 [更新清单地址](https://github.com/keyu98/kurocat/releases/download/hachiware-updates/KuroCatHachiware-update.json)读取最新小八 Release。安装仍按标签匹配对应平台包，并校验 SHA-256。

应用显示名、窗口标题、二进制名称和打包图标在 [Tauri 配置](../src-tauri/tauri.hachiware.json) 中设置。图标源文件为 `src-tauri/icons/hachiware.svg`，可用 `npm run tauri -- icon src-tauri/icons/hachiware.svg --output <目录>` 重新生成。修改名称时同步核对前端和 Rust 的应用名、发布文件名及更新时校验的应用包信息。macOS 签名证书可复用上文的 Actions secrets。
