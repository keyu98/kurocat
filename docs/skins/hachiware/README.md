# 小八（Hachiware）外观记录

小八是双猫版的第四个外观选项，沿用通用 3D 猫体型和动作，前端与 Rust 内置目录共用 `src/assets/hachiware/skin.json`。

## 造型来源与边界

- 浅蓝头纹在 3D 网格上绕过头顶并连接耳根，额头中央留出白色「八」字分缝。缩小圆眼，并将带短线的粉色腮红绘入脸部毛色，待机和动作中均可见。配色和纹样为程序生成，参考[动画官方角色页](https://www.anime-chiikawa.jp/chara.html)。
- 按本次需求用三条程序生成的渐细曲线表现呆毛，曲线随头部动作一起转动。尾尖颜色沿尾巴曲线定位，覆盖末段和圆形端盖。
- 更接近原画的圆头、短身和短尾比例需要独立建模。本轮保留通用网格与骨架。皮肤配置里的 `spots` 供标准版的 2D 路径继续使用。

## 预览与验收

- 正面与菜单截图：`node scripts/preview-hachiware.mjs <输出目录> [appearance...]`（需要本机 Chromium，可用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定）。
- `npm run test:duo:browser` 覆盖小八的外观切换与渲染，并验证土豆、发财和土豆&发财的双猫版交互。
- 从屏幕边缘探头切换到小八时，恢复完整桌宠视图。逗猫棒和钓鱼场景沿用土豆模型。
