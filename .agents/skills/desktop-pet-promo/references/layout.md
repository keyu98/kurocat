# 用实机截图排版

`scripts/compose_poster.py` 使用 Python 3.10+ 和 Pillow 10+。给脚本提供覆盖文案字符的常规、粗体字体文件，例如 Noto Sans CJK SC。清单和原始截图可以放在临时工作目录，**图片路径相对于清单**。

从仓库根目录运行，替换字体路径和输入输出文件名。

```bash
python3 .agents/skills/desktop-pet-promo/scripts/compose_poster.py poster.json \
  --font-regular /path/to/NotoSansCJKsc-Regular.otf \
  --font-bold /path/to/NotoSansCJKsc-Bold.otf \
  --output hachiware-v5.3.0-xiaohongshu.png
```

下面是一张表情对照卡的清单示例。截图文件名和裁切坐标须匹配你实际捕获的源图。

```json
{
  "title": "小八桌宠 v5.3.0 更新",
  "subtitle": "Windows x64 / macOS 通用 · 本版新功能",
  "cards": [
    {
      "title": "专注时的小表情",
      "lines": ["打字或使用鼠标时", "小八会随机吐舌或向右舔一下"],
      "images": [
        {"file": "typing-tongue.png", "crop": [91, 128, 317, 310], "label": "吐舌"},
        {"file": "mouse-lick.png", "crop": [24, 120, 244, 303], "label": "向右舔"}
      ]
    }
  ],
  "footer": {"left": "桌面领养一只小八", "right": "kyle-z.com/chiikawa-hachiware"}
}
```

- `cards` 收 1–4 张卡片，每张配 1–2 行说明。一张图直接居中，两张图默认并排，可设 `label` 标记动作。给卡片加 `"layout": "stacked"` 可将两张图上下排列，适合角色画面配设置条截图。
- `crop` 用 `[左, 上, 右, 下]` 像素坐标，右、下边界不计入。省略时保留不透明截图的整张画面，透明图取可见边界。脚本等比缩放。
- `subtitle`、`footer` 和 `callout` 可省略。`footer.right`（如 `kyle-z.com/chiikawa-hachiware`）默认用浅灰蓝 `#8aa6b8` 渲染，避免像黑色广告链接。小红书渠道**省略指向「发布页」「官网」「下载」的 `callout`**，防止站外引导触发风控；`callout` 仅用于应用内设置等中性操作说明，格式为 `callout.text` 加可选的 `callout.image`，图片字段与卡片图片一致。
- 若在其他渠道需要放深色系统的菜单或按钮截图，可加 `"tone": "light"`，脚本会把暗色界面按亮度映射成白底蓝字的浅色圆角按钮（`#286e9b` 文字、浅蓝描边），保留原始截图的文字和图标；示例：`{"file": "context-menu.png", "crop": [10, 20, 360, 85], "tone": "light"}`。导出后仍需打开成图确认按钮文字清晰、与背景对比适中。
