# 小八（Hachiware）外观记录

小八是双猫版的第四个外观选项。`src/hachiware3d.ts` 生成独立网格和头部骨骼，配色由前端和 Rust 目录共用的 `src/assets/hachiware/skin.json` 提供。

## 造型

- 正面用官网角色图和用户给定的立姿对齐脸宽、眼嘴和腮红的相对高度。侧面补足脸颊与后脑的厚度，背面核对蓝帽下缘和靠近身体底部的短蓝尾。模型和纹样由程序生成。[动画官网](https://www.anime-chiikawa.jp/chara.html) · [富士电视台第 344 话](https://mezamashi.media/articles/-/311746) · [FuRyu 周边正侧背](https://prtimes.jp/main/html/rd/p/000002339.000005167.html)
- 耳尖从同一片头身网格抬起，拥有各自的变形骨骼。正面蓝帽在额头分出「八」字白缝，色界绕过耳根延伸到后脑。短手的位置也对照了趴低、举手和捧物姿态。[ナガノ LINE 表情](https://store.line.me/stickershop/product/29118925/ja) · [富士电视台第 335 话](https://mezamashi.media/articles/-/284910)
- 毛色使用平涂色块，头身、四肢和刘海分色线分别控制线宽。刘海两侧用连续曲线过渡到耳根。站姿脚下有一块椭圆接触影，坐下时接触影淡出，脚向前弯，肚子和尾巴仍然可见。
- 普通脸保留 ω 嘴，摸头和钓到鱼时使用闭眼笑，探头、受到惊吓和鱼咬钩时使用惊讶脸。用力甩动后出现眼下泪滴，连续按键惹恼或拍爪时出现折眉。打字和收线时用专注脸，睡觉与隐私模式分别处理。[ナガノ LINE「ちいかわ４」](https://store.line.me/stickershop/product/17622207/ja) · [富士电视台第 188 话](https://mezamashi.media/articles/-/4279) · [原作「パピコ」篇](https://x.com/ngnchiikawa/status/2119790294732517880)
- 戴上耳机时整体为天蓝色（取自 `skin.json` 的 `accentColor`）＋黑色粗描边的漫画造型：耳罩、头梁、cushions 与金属件统一为 shell 蓝平涂，外加 inverted-hull 黑色轮廓（`showOutline` 开关，仅漫画风开启）；不发光的 LED 灯环与麦克风指示灯隐藏，麦克风为单根深色杆；耳机紧贴头部但保留清晰轮廓（缩放 1.48/1.20/1.10，x 向保持 ~1.5 避免耳罩穿入脸颊）；两侧耳罩外侧各有一条挎包同款蓝色小鱼图案（程序按参考图 1:1 绘制，`getFishTexture`）。土豆/发财仍为原电竞风。

## 区域截图

小八版和双猫版的小八外观使用全局快捷键开始区域截图。默认快捷键为 Windows 的 `Ctrl+Shift+9` 或 macOS 的 `⌘+Shift+9`，可在右键菜单的耳机设置下点「截图快捷键」并按下新的组合键。系统接受新组合键后会保存设置，冲突时继续使用原快捷键。

触发快捷键后桌面定格，小八会在选区上方继续做拍照动作。截图只裁切定格的桌面图像。拖动划定选区，松手后可以移动选区。点选区旁的「确认截图」或按 Enter 后，截图会复制为剪贴板图像，并以 PNG 保存到系统图片目录下的 `KuroCat` 文件夹，同时播放快门声。按 Esc 或点「取消」结束选区。macOS 首次使用可能需要在「隐私与安全性」中允许屏幕录制。相机和双手握持姿态参考 2020 年 12 月 25 日原作「最初の一枚」最后一排的试拍画面。 [ナガノ漫画原帖](https://x.com/ngnchiikawa/status/1342408869675376640)

## 预览与验收

| 入口 | 小八动作 |
| --- | --- |
| 桌宠和 OBS 浏览器源 | 开始按键或用鼠标时，小八向后坐到展开的旧纸箱上，再伸爪跟随输入。用鼠标时，空闲的前爪托住脸颊，按键时回到键盘。中央键左右交替，单次短按也会触键。键鼠切换时保持坐姿，停止输入约 1.35 秒后开始起身，纸箱跟着收合。设置里可开启「隐藏键盘」（仅小八显示该选项，默认关闭），开启后键鼠隐藏，小八保持站立并用眼睛跟随指针。 |
| 屏幕边缘探头 | 按当前头骨投影裁切，入场抬头探看，短手贴住边缘。 |
| 逗猫棒 | 快碎步追羽毛，压低身体蓄力，短跳伸出一只手拍击，落地后收手。 |
| 钓鱼 | 抱竿后仰再前送，咬钩时抬耳，收线时双手配合。竿柄跟随小八的手，捕获正常进入鱼篓。 |

- `npm run preview:hachiware -- <输出目录> hachiware` 输出桌宠实渲染正面、斜侧、侧面、后侧和菜单截图。安装 Playwright Chromium 后可直接运行，也可通过 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定本机 Chromium。
- `npm run preview:hachiware -- <输出目录> --typing` 输出坐姿打字的正面、斜侧和侧面截图。
- `npm run preview:hachiware -- <输出目录> --turntable` 输出同尺度、无道具的正面、斜侧、侧面和背面实渲染。
- `npm run preview:hachiware -- <输出目录> hachiware --headphones` 输出小八戴漫画风耳机的正面、斜侧和侧面截图；对其他外观（如 `tudou`）同样生效，可回归原电竞风耳机。
- `npm run preview:hachiware -- <输出目录> --expressions` 输出各表情正面和 126 像素宽的缩小样张。
- `npm run preview:hachiware -- <输出目录> hachiware --compare <参考图.png>` 额外输出无键盘的干净站姿图，并生成与参考图左右并排对比的 `hachiware-compare.png`。
- `npm run test:duo:browser -- --capture-hachiware` 验证小八各交互入口及土豆、发财和双猫同屏回归，并把小八交互截图保存到系统临时目录。
