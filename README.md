# 土豆和发财

我从 [qianyiai/KuroCat](https://github.com/qianyiai/KuroCat) fork 了这个项目，给家里的两只猫——土豆和发财——做成专属的 3D 桌宠。这里主要迭代它们的外观、动作和一起待在桌面上的玩法。

<p align="center">
  <img src="src-tauri/icons/duo.png" alt="土豆和发财的双猫版图标" width="176" />
</p>

[下载土豆和发财双猫版](https://github.com/keyu98/kurocat/releases/latest)

## 两只猫

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/skins/tudou/front.png" alt="土豆的 3D 正面渲染" width="280" /><br />
      <strong>土豆</strong><br />
      蓝灰三花英短，有一小块橘色额斑和圆圆的铜橙色眼睛。<br />
      <a href="docs/skins/tudou/README.md">土豆的外观记录</a>
    </td>
    <td align="center" width="50%">
      <img src="docs/skins/orange-white-longhair/preview.png" alt="发财的 3D 正面渲染" width="280" /><br />
      <strong>发财</strong><br />
      橘白长毛，有蓬松的围脖、粉鼻子和自然卷起的尾巴。<br />
      <a href="docs/skins/orange-white-longhair/head-pat-swat.md">发财的摸头与挥爪记录</a>
    </td>
  </tr>
</table>

## 桌面互动

- **单独陪伴或双猫同屏。** 首次启动显示土豆。在右键菜单或托盘的「角色外观」中选择土豆、发财或「土豆&发财」。双猫同屏时，两只猫会合作敲键盘并碰爪交班。
- **贴边探头。** 把桌宠拖到显示器边缘松手，猫咪会搭着前爪探头。贴住左右边缘时，它们会斜向上看，露出一小截肩胸。双猫同屏时两只一起探头，拖动任意一只离开边缘即可恢复完整外观。
- **摸头、提起和摇晃。** 抚摸猫头会触发各自的表情和挥爪反应。提起或轻摇猫咪时，它们也会有不同的姿态和反馈。
- **桌边钓鱼。** 从右键菜单或托盘开启「钓鱼模式」，猫会坐在 3D 小木船上钓鱼。按住小船可以在当前显示器上拖动。右键小船打开原来的桌宠菜单，可用「尺寸缩放」按猫的大小调整，也可退出钓鱼。鼠标靠近鱼篓时会出现点击提示，点鱼篓可查看今日和最近 7 天的收获、解锁图鉴或放归单条鱼。打字会加快咬钩，持续打字提高蓝纹鳅的出现概率。最多 100 条已放归的鱼沿当前显示器边缘游动，超出时自动收回最早放归的鱼；打字会惊散鱼群，点鱼篓里的「全部收回」可让它们回到鱼篓。重启后再次开启钓鱼时会恢复小船位置、鱼篓、图鉴和已放归的鱼。
- **按自己的桌面习惯摆放。** 支持 65% 和 108 键布局、20%–150% 缩放、鼠标穿透及多显示器摆放。角色和设置会在下次启动时恢复。

## 下载与安装

前往 [GitHub 发布页](https://github.com/keyu98/kurocat/releases/latest)，选择带 `TudouFacai` 前缀的双猫版附件。

| 平台 | 下载与打开方式 |
| --- | --- |
| Windows x64 | 下载 `TudouFacai-Windows-x64-v<版本>.exe`，双击运行。需要 WebView2 时可从 [微软官网下载运行库](https://developer.microsoft.com/en-us/microsoft-edge/webview2/#download-section)。 |
| macOS（Apple Silicon / Intel） | 下载 `TudouFacai-macOS-universal-v<版本>.dmg`，打开后把「土豆和发财.app」拖到「应用程序」。首次启动时按系统提示授予「辅助功能」和「输入监控」权限。 |

### 应用内更新

应用启动后会自动检查双猫版新版本，运行期间每 6 小时复查。发现更新后，点击桌宠上方的「更新」，或使用右键菜单、托盘里的更新入口。应用会下载更新包、校验 SHA-256、替换原程序并重启，保留角色和设置。早于自动更新功能的版本需要从发布页手动换装一次。

## 从源码构建

```sh
git clone https://github.com/keyu98/kurocat.git
cd kurocat
npm ci
```

- **Windows x64** 使用 Rust MSVC 和 Visual Studio C++ 工具，运行 `npm run tauri:build:duo`。默认输出为 `src-tauri/target/x86_64-pc-windows-msvc/release/TudouFacai.exe`。
- **macOS Universal** 在 macOS 安装 Rust 的 `aarch64-apple-darwin` 和 `x86_64-apple-darwin` 目标，运行 `npm run tauri:build:duo:macos`。DMG 与更新包的封装见 [macOS 构建流程](.github/workflows/duo-macos.yml)。

双猫版设置存放在 Windows 的 `%APPDATA%\kuro-cat-duo\settings.json` 或 macOS 的 `~/Library/Application Support/kuro-cat-duo/settings.json`。

## 维护与发布

维护范围和开发入口见 [AGENTS.md](AGENTS.md)。双猫版通过 `v<版本>-duo` 标签发布，版本同步、双平台打包、签名和更新清单验收见 [`$release-tudou-facai`](.agents/skills/release-tudou-facai/SKILL.md)。图标的参考视角见[双猫版图标记录](docs/skins/duo-icon.md)。

macOS 发布默认使用临时签名。维护者可用 `scripts/macos-codesign.sh create-cert <仓库外的目录>` 生成稳定签名证书，并配置 GitHub Actions 的 `MACOS_SIGNING_CERT_P12_BASE64` 和 `MACOS_SIGNING_CERT_PASSWORD`。持续沿用同一张证书可减少升级后重新授权的情况。

## 许可与致谢

感谢 KuroCat 作者和贡献者提供桌宠基础。本仓库遵循 [MIT License](LICENSE)。随上游保留的大肥鱼素材署名及许可见 [素材许可文件](src/assets/dafeiyu/LICENSE-MIT.txt)。
