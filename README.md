# 土豆和发财

土豆是有一小块橘色额斑的蓝灰三花英短，发财是围着蓬松毛领的橘白长毛。我在 [KuroCat](https://github.com/qianyiai/KuroCat) 的基础上把家里的这两只猫做成了 3D 桌宠。它们会跟着你打字，也能一起追逗猫棒、坐船钓鱼。

## 下载与安装

前往 [GitHub 发布页](https://github.com/keyu98/kurocat/releases/latest)，选择以 `TudouFacai` 开头的双猫版附件。

| 平台 | 安装方式 |
| --- | --- |
| Windows x64 | 下载 `TudouFacai-Windows-x64-v<版本>.exe` 后双击运行。如果系统缺少 WebView2，请安装 [微软 WebView2 运行库](https://developer.microsoft.com/en-us/microsoft-edge/webview2/#download-section)。 |
| macOS（Apple Silicon / Intel） | 打开 `TudouFacai-macOS-universal-v<版本>.dmg`，把「土豆和发财.app」拖到「应用程序」。首次启动时按系统提示授予「辅助功能」和「输入监控」权限。 |

## 基本使用

首次启动会显示土豆。右键点击猫咪或打开系统托盘，在「角色外观」里选择土豆、发财或「土豆&发财」。按住猫咪可以拖动，菜单里也可以调大小、切换键盘布局、打开鼠标穿透和检查更新。开启鼠标穿透后，按住 `Alt` 可临时操作桌宠。

## 玩法演示

动图录自当前源码的双猫版前端，桌面输入在浏览器中模拟。

### 双猫同屏与打字

切到「土豆&发财」，两只猫会碰爪交班。打字时，它们会一起敲同一把键盘。

![土豆和发财碰爪后一起敲键盘](docs/demos/duo-typing.webp)

### 贴边探头

把猫咪拖到屏幕边缘再松手，它们会搭着前爪探头。往屏幕里面拖，就能看到完整的猫咪。

![两只猫在屏幕左侧探头，再被拖回桌面](docs/demos/edge-peek.webp)

### 摸头

把鼠标移到猫头上来回轻摸。土豆会眯眼，发财有时会挥爪。

![鼠标先摸土豆，土豆眯起眼睛，再摸发财，发财抬起爪子](docs/demos/head-pat.webp)

### 提起与摇晃

按住猫咪提起来，它们会放松四肢。来回摇一摇，还能看到晕乎乎的小星星。

![两只猫被提起后垂下四肢，摇晃后头顶冒出星星](docs/demos/pickup.webp)

### 逗猫棒

从右键菜单或托盘进入「逗猫棒模式」，移动鼠标挥动羽毛，两只猫会追着扑。按 `Esc` 退出。

![两只猫在桌面上追随移动的羽毛](docs/demos/feather-wand.webp)

### 桌边钓鱼

从右键菜单或托盘开启「钓鱼模式」。拖动小木船可以换位置，打字能让鱼更快咬钩。

![两只猫坐在小木船上抛竿，等鱼上钩后收线](docs/demos/boat-fishing.webp)

### 鱼篓与图鉴

点小船旁的鱼篓查看收获和解锁的鱼种。可以把鱼放归到屏幕边缘，再用「全部收回」让它们回到鱼篓。

![打开鱼篓图鉴查看橙带小丑鱼，将它放归桌面后再收回](docs/demos/fishing-journal.webp)

## 项目资料

- [从源码构建与发布](docs/build-and-release.md)
- [土豆的外观记录](docs/skins/tudou/README.md) · [发财的摸头与挥爪记录](docs/skins/orange-white-longhair/head-pat-swat.md)

感谢 KuroCat 作者和贡献者提供桌宠基础。本仓库遵循 [MIT License](LICENSE)，上游大肥鱼素材另见 [素材许可](src/assets/dafeiyu/LICENSE-MIT.txt)。
