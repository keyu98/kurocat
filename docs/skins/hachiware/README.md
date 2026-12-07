# 小八（Hachiware）外观记录

小八是双猫版的第四个外观选项。`src/hachiware3d.ts` 生成独立网格和头部骨骼，配色由前端和 Rust 目录共用的 `src/assets/hachiware/skin.json` 提供。

## 造型

- 正面用官网角色图和用户给定的立姿对齐脸宽、眼嘴和腮红的相对高度。侧面补足脸颊与后脑的厚度，背面核对蓝帽下缘和靠近身体底部的短蓝尾。模型和纹样由程序生成。[动画官网](https://www.anime-chiikawa.jp/chara.html) · [富士电视台第 344 话](https://mezamashi.media/articles/-/311746) · [FuRyu 周边正侧背](https://prtimes.jp/main/html/rd/p/000002339.000005167.html)
- 耳尖从同一片头身网格抬起，拥有各自的变形骨骼。正面蓝帽在额头分出「八」字白缝，色界绕过耳根延伸到后脑。短手的位置也对照了趴低、举手和捧物姿态。[ナガノ LINE 表情](https://store.line.me/stickershop/product/29118925/ja) · [富士电视台第 335 话](https://mezamashi.media/articles/-/284910)
- 毛色使用平涂色块，头身、四肢和刘海分色线分别控制线宽。刘海两侧用连续曲线过渡到耳根。站姿脚下是一块椭圆接触影，趴姿把脚、尾巴和接触影一同收起。
- 普通脸保留 ω 嘴，摸头和钓到鱼时使用闭眼笑，探头、受到惊吓和鱼咬钩时使用惊讶脸。用力甩动后出现眼下泪滴，连续按键惹恼或拍爪时出现折眉。打字和收线时用专注脸，睡觉与隐私模式分别处理。[ナガノ LINE「ちいかわ４」](https://store.line.me/stickershop/product/17622207/ja) · [富士电视台第 188 话](https://mezamashi.media/articles/-/4279) · [原作「パピコ」篇](https://x.com/ngnchiikawa/status/2119790294732517880)

## 预览与验收

| 入口 | 小八动作 |
| --- | --- |
| 桌宠和 OBS 浏览器源 | 手按键时趴低到键盘后，圆头露在键盘上方，双手搭键。中央键左右交替，短按也完成触键，停顿时双手回到键面，闲下来恢复全身。保留尾键、摸头、鼠标、拖起、休眠及隐私闭眼。 |
| 屏幕边缘探头 | 按当前头骨投影裁切，入场抬头探看，短手贴住边缘。 |
| 逗猫棒 | 快碎步追羽毛，压低身体蓄力，短跳伸出一只手拍击，落地后收手。 |
| 钓鱼 | 抱竿后仰再前送，咬钩时抬耳，收线时双手配合。竿柄跟随小八的手，捕获正常进入鱼篓。 |

- `npm run preview:hachiware -- <输出目录> hachiware` 输出桌宠实渲染正面、斜侧、侧面、后侧和菜单截图。安装 Playwright Chromium 后可直接运行，也可通过 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定本机 Chromium。
- `npm run preview:hachiware -- <输出目录> --typing` 输出趴姿打字的正面、斜侧和侧面截图。
- `npm run preview:hachiware -- <输出目录> --turntable` 输出同尺度、无道具的正面、斜侧、侧面和背面实渲染。
- `npm run preview:hachiware -- <输出目录> --expressions` 输出各表情正面和 126 像素宽的缩小样张。
- `npm run preview:hachiware -- <输出目录> hachiware --compare <参考图.png>` 额外输出无键盘的干净站姿图，并生成与参考图左右并排对比的 `hachiware-compare.png`。
- `npm run test:duo:browser -- --capture-hachiware` 验证小八各交互入口及土豆、发财和双猫同屏回归，并把小八交互截图保存到系统临时目录。

## 发布小八版检查清单

小八版的版本分发站是独立仓库 [keyu98/chiikawa-hachiware](https://github.com/keyu98/chiikawa-hachiware) 里的静态页面，版本列表数据**手动维护**：每次在本仓库发布小八版 Release 后，记得同步更新该仓库 `index.html` 中的 `RELEASES` 数据，并 push 到其 `main`（push 后 Pages 自动部署）。线上地址：https://kyle-z.com/chiikawa-hachiware/

要改的字段（新增版本时把新对象放在 `RELEASES` 数组最前面）：

| 字段 | 说明 |
| --- | --- |
| `version` | 版本号，如 `v5.1.9`。 |
| `tag` | Release 标签，命名规律 `v<版本>-hachiware`。 |
| `date` | 发布日期（YYYY-MM-DD）。 |
| `latest` | 仅最新版本为 `true`，同时把上一个版本的 `latest` 改为 `false`。 |
| `notes` | 精简中文更新说明，逐条列出。 |
| `assets` | 下载按钮：`name` 为按钮文案，`file` 为资产文件名，`size` 为文件大小（MB）。 |

资产文件名命名规律（与 [hachiware-release.yml](../../.github/workflows/hachiware-release.yml) 产物一致）：

- Windows：`KuroCatHachiware-Windows-x64-v<版本>.exe`
- macOS DMG：`KuroCatHachiware-macOS-universal-v<版本>.dmg`
- macOS 应用内更新包：`KuroCatHachiware-macOS-universal-v<版本>.app.tar.gz`

只要新 Release 资产沿用以上命名，下载链接无需改动——按钮地址由 `tag + file` 自动拼出；只有命名变化或资产增减时才需要同步调整 `assets`。

验证方式：

1. 本地用浏览器打开 `index.html`，确认新版本卡片、按钮文案与大小显示正确；
2. push 后访问 https://kyle-z.com/chiikawa-hachiware/ 确认线上已更新；
3. 抽查新版本的下载按钮地址返回 200（如 `curl -sIL -o /dev/null -w '%{http_code}' <下载地址>`）。
