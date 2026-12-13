# 从清单导出

在仓库根目录使用 Bash、Python 3.10+、Pillow 10+ 和 Noto Sans CJK SC。视频另需带 libx264 的 FFmpeg 与 ffprobe。复制所需的示例清单到本次素材目录，替换其中的版本、角色、平台、功能和文件名。**素材路径相对于清单**。仓库附成品与清单，原始截图、帧和音轨由本次制作提供。

```bash
skill=.agents/skills/desktop-pet-promo
font=/usr/share/fonts/google-noto-cjk/NotoSansCJKsc  # 改为本机字体路径前缀
fonts=(--font-regular "$font-Regular.otf" --font-medium "$font-Medium.otf"
       --font-bold "$font-Bold.otf" --font-black "$font-Black.otf")
mkdir -p dist/promo
cp -n "$skill"/references/{poster,video}.json dist/promo/
```

两个脚本共用 1242 × 1656 底稿。底色 `#f2f8fc`，主标题 `#21394b`，说明 `#4c6b82`，强调色 `#3688b8`。标题从 (72, 113) 起，Black 77 px，副标题 Regular 34 px。白卡圆角 33 px，描边 `#c8e0ef`。保留四个字重以匹配参考稿。

## 宣传图

按 [poster.json](poster.json) 填写 `cards`。更新总览优先排满四格，内容多时另做装扮、互动等专题。支持 1–4 格，每格 1–2 行说明、1–2 张截图。默认单图居中，双图并排并可用 `label` 标识差异。

- `crop` 为 [左, 上, 右, 下] 像素，右、下边界不计入。省略时按透明边界裁切，等比缩放。探头图用 `edge` 指定 `left`、`right`、`top` 或 `bottom`，并排对照时分别指定左右。
- 卡片设 `"layout": "stacked"` 可上下排列角色和设置条。深色控件可给图片设 `"tone": "light"` 转成浅色圆角样式，检查文字与图标是否清晰。
- 仅中性操作说明可用 `callout.text` 与可选的 `callout.image`。静态图的 `footer.right` 用 `#8aa6b8` 小字，非小八项目核对域名归属，不需要时移除。

```bash
python3 "$skill/scripts/compose_poster.py" dist/promo/poster.json \
  "${fonts[@]}" --output dist/promo/update.png
```

## 演示视频

按 [video.json](video.json) 填写 `segments`。每段一行标题和一句操作说明，`frames` 匹配一组按文件名排序的连续 PNG，例如 `frames/type-000.png` 至 `frames/type-079.png` 共 4 秒。避免缺帧和混入上次的素材。使用直接切换与全片细进度条。

- 换素材时先删除示例的 `focus`，脚本会按整段可见范围固定取景。若要精调，用 [原帧中心 x, 原帧中心 y, 放大倍数] 指定取景。示例基于 630 × 660 画布。探头用 `edge` 贴齐对应边缘。
- `audio` 指向本次音轨，省略则静音。按画面时长裁切或补静音。导出时忽略 `footer.right`，检查可见文案中的常见网址和引导词，移除输入元数据。仍须人工检查每段的素材和声音。
- 参考片 20 秒、400 帧。输出 H.264、yuv420p，有声时 AAC 128 kbps。若本机 FFmpeg 无 libx264，传 `--ffmpeg /path/to/ffmpeg`。达到 20,000,000 字节时脚本拒绝替换成品，精简片段或提高 `--crf` 至 20–23 后重新导出。

```bash
python3 "$skill/scripts/compose_video.py" dist/promo/video.json \
  "${fonts[@]}" --output dist/promo/demo.mp4 &&
ffprobe -v error -show_entries stream=codec_name,width,height,pix_fmt,avg_frame_rate,nb_frames:format=duration,size \
  -of json dist/promo/demo.mp4 &&
ffmpeg -v error -xerror -i dist/promo/demo.mp4 -f null -
```

将成品和[参考片](hachiware-v5.4.0-demo-no-url.mp4)分别打开，核对动作节奏、角色大小、字幕和页脚。确认进度条到达末端，全片右下角留空。
