# 仓库工作指南

## 项目定位

本仓库 fork 自 [qianyiai/KuroCat](https://github.com/qianyiai/KuroCat)，用于给维护者家里的两只猫土豆和发财定制桌宠。默认维护目标是 Windows x64 和 macOS Universal 的「土豆和发财」双猫版。功能和文档以土豆、发财、「土豆&发财」及新增的小八外观为验收范围。上游标准版、其他角色、Web、Android 和 MCP 按用户明确指定的任务范围维护。

## 双猫版入口

| 内容 | 入口 |
| --- | --- |
| 土豆、发财、联合外观素材 | `src/assets/tudou/`、`src/assets/orange-white-longhair/`、`src/assets/tudou-facai/` |
| 小八外观素材 | `src/assets/hachiware/`、[小八造型记录](docs/skins/hachiware/README.md) |
| 角色目录和默认值 | `src/catSkins.ts`、`src-tauri/src/cats.rs`、`src-tauri/src/config.rs` |
| 3D 动作与双猫互动 | `src/catEngine3d.ts`、`src/longhair3d.ts`、`src/duoCooperation3d.ts` |
| 屏幕边缘探头和原生拖拽 | `src/screenEdgePeek.ts`、`src/main.ts`、`src-tauri/src/edge_peek.rs`、`src-tauri/src/lib.rs` |
| 应用内更新与发布 | `src-tauri/src/updater.rs`、`.github/workflows/duo-release.yml`、[发布 Skill](.agents/skills/release-tudou-facai/SKILL.md) |

- 双猫版的前端构建模式是 `duo`，Rust 构建 feature 是 `duo`。修改角色默认值、目录或外观选项时，同步检查前端与 Rust 的对应逻辑，兼容旧版 `kuro-cat-duo` 设置。
- 保留两只猫已有的辨识特征和各自互动。修改造型时，以用户提供的照片及已有造型记录为参考，按受影响的视角和动作验收。[土豆造型记录](docs/skins/tudou/README.md) · [发财互动记录](docs/skins/orange-white-longhair/head-pat-swat.md)
- 修改双猫共享交互时，验证土豆单独显示、发财单独显示和双猫同屏。涉及托盘、拖拽、屏幕边缘或应用内更新时，核验对应的原生桌面入口。

## 构建与发布

- 制作或修订桌宠宣传图、更新海报和演示视频时，先看 [desktop-pet-promo](.agents/skills/desktop-pet-promo/SKILL.md) 内的参考图和无网址参考视频，沿用对应模板。

- 前端构建使用 `npm run build:duo`。双猫交互回归使用 `npm run test:duo:browser`，Rust 回归使用 `cargo test --locked --manifest-path src-tauri/Cargo.toml --features duo --lib`。按改动范围选择验证项，并报告实际验证的平台。
- Windows 便携包使用 `npm run tauri:build:duo`，macOS 通用 App 使用 `npm run tauri:build:duo:macos`。
- 对外发布按用户授权执行，使用 [`$release-tudou-facai`](.agents/skills/release-tudou-facai/SKILL.md) 处理版本、`v<版本>-duo` 标签、GitHub Releases 和升级验收。
