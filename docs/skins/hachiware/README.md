# 小八（Hachiware）外观记录

小八是双猫版的第四个外观选项。`src/hachiware3d.ts` 生成独立网格和头部骨骼，配色由前端和 Rust 目录共用的 `src/assets/hachiware/skin.json` 提供。

## 造型

- 正面按动画角色图取形。圆头与短身连成一个网格，含耳的头部约占全高六成。小蓝耳、圆豆眼、带短线的腮红、短手短脚和小嘴按正面位置重建。上一轮的呆毛已按动画参考去掉。[动画官方角色图](https://www.anime-chiikawa.jp/images/img_chara_02_sp.png)
- 头顶蓝斑在额头留出「八」字白缝并包到后脑。短手和蓝尖尾巴有自己的曲线，沿用桌宠的打字、触鼠和尾键动作输入。转头、眨眼、抚摸、休眠与隐私表情由同一套桌宠状态驱动。
- 模型与纹样均为程序生成。官方角色图用于比对正面，侧面和背面的厚度在三维网格中补足。

## 预览与验收

- `npm run preview:hachiware -- <输出目录> hachiware` 输出桌宠实渲染正面、斜侧、侧面、后侧和菜单截图。安装 Playwright Chromium 后可直接运行，也可通过 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定本机 Chromium。
- `npm run test:duo:browser` 验证独立网格、头身轮廓、腮红和蓝尾尖的 WebGL 像素、小八的打字和隐私状态，以及土豆、发财与同屏回归。
- 从探头状态切到小八会恢复完整桌宠视图。逗猫棒和钓鱼场景沿用土豆模型。
