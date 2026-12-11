#!/usr/bin/env python3
"""Compose a 1242 × 1656 PNG from screenshots described by a JSON manifest."""

import argparse
import json
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageOps


WIDTH, HEIGHT = 1242, 1656
INK = "#17344b"
SECONDARY = "#3d5d70"
LINK_MUTED = "#8aa6b8"


def card_frames(count):
    if count == 1:
        return [(68, 330, 1106, 1100)]
    if count == 2:
        return [(68, y, 1106, 535) for y in (330, 895)]
    frames = [(68, 330, 538, 535), (635, 330, 538, 535)]
    if count == 3:
        return frames + [(352, 895, 538, 535)]
    return frames + [(68, 895, 538, 535), (635, 895, 538, 535)]


def to_light_button(image):
    histogram = image.convert("L").histogram()
    total = sum(histogram)
    median = next(i for i in range(256) if sum(histogram[:i + 1]) >= total * 0.5)
    low = min(median, 60)
    high = max(low + 32, next(i for i in range(255, -1, -1) if sum(histogram[:i + 1]) >= total * 0.99))
    low, high = max(0, low - 2), min(255, high + 2)
    gray = image.convert("L")
    channels = [
        gray.point([round(bg + (fg - bg) * min(1.0, max(0.0, (v - low) / (high - low)))) for v in range(256)])
        for bg, fg in zip((255, 255, 255), (40, 110, 155), strict=True)
    ]
    remapped = Image.merge("RGBA", (*channels, image.getchannel("A")))
    mask = Image.new("L", remapped.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, remapped.width - 1, remapped.height - 1), radius=10, fill=255)
    remapped.putalpha(ImageChops.multiply(remapped.getchannel("A"), mask))
    return remapped


def load_screenshot(spec, source_dir):
    path = source_dir / spec["file"]
    with Image.open(path) as original:
        screenshot = ImageOps.exif_transpose(original).convert("RGBA")
    crop = spec.get("crop", screenshot.getchannel("A").getbbox())
    if crop is None or len(crop) != 4 or any(type(edge) is not int for edge in crop):
        raise ValueError(f"{path}: expected a visible screenshot and four integer crop edges")
    left, top, right, bottom = crop
    if not (0 <= left < right <= screenshot.width and 0 <= top < bottom <= screenshot.height):
        raise ValueError(f"{path}: crop {crop} is outside the {screenshot.width} × {screenshot.height} image")
    cropped = screenshot.crop(crop)
    if cropped.getchannel("A").getbbox() is None:
        raise ValueError(f"{path}: crop {crop} contains no visible pixels")
    tone = spec.get("tone")
    if tone not in (None, "light"):
        raise ValueError(f"{path}: expected tone 'light', got {tone!r}")
    return to_light_button(cropped) if tone == "light" else cropped


def compose(manifest, source_dir, regular, bold):
    cards = manifest["cards"]
    if not isinstance(cards, list) or not 1 <= len(cards) <= 4:
        raise ValueError("Expected one to four cards per poster")

    poster = Image.new("RGB", (WIDTH, HEIGHT), "#eef6fa")
    draw = ImageDraw.Draw(poster)

    @lru_cache(maxsize=None)
    def font(path, size):
        return ImageFont.truetype(str(path), size)

    def text(x, y, value, size, max_width, *, strong=False, color=INK, anchor="lt"):
        if not isinstance(value, str) or not value.strip() or value.splitlines() != [value]:
            raise ValueError(f"Expected a single line of text, got {value!r}")
        path = bold if strong else regular
        for candidate in range(size, 17, -1):
            chosen = font(path, candidate)
            if draw.textlength(value, font=chosen) <= max_width:
                draw.text((x, y), value, fill=color, font=chosen, anchor=anchor)
                return
        raise ValueError(f"Text is too long for its slot: {value!r}")

    def place(spec, rect):
        screenshot = load_screenshot(spec, source_dir)
        x, y, width, height = rect
        fitted = ImageOps.contain(screenshot, (width, height), Image.Resampling.LANCZOS)
        position = (x + (width - fitted.width) // 2, y + (height - fitted.height) // 2)
        poster.paste(fitted, position, fitted)
        if spec.get("tone") == "light":
            radius = round(10 * fitted.width / screenshot.width)
            draw.rounded_rectangle(
                (position[0], position[1], position[0] + fitted.width - 1, position[1] + fitted.height - 1),
                radius=radius, outline="#8cb9d4", width=2,
            )

    draw.rounded_rectangle((69, 85, 177, 96), radius=5, fill="#307c9f")
    text(67, 129, manifest["title"], 71, 1106, strong=True)
    if subtitle := manifest.get("subtitle"):
        text(70, 229, subtitle, 33, 1102, color=SECONDARY)
    draw.line((69, 290, 1173, 290), fill="#d1e3ec", width=2)

    for card, (x, y, width, height) in zip(cards, card_frames(len(cards)), strict=True):
        lines, images = card["lines"], card["images"]
        if not isinstance(lines, list) or not 1 <= len(lines) <= 2:
            raise ValueError(f"{card['title']}: expected one or two caption lines")
        if not isinstance(images, list) or not 1 <= len(images) <= 2:
            raise ValueError(f"{card['title']}: expected one or two screenshots")
        layout = card.get("layout", "side-by-side")
        if layout not in ("side-by-side", "stacked") or (layout == "stacked" and len(images) != 2):
            raise ValueError(f"{card['title']}: stacked layout requires two screenshots")

        divider = y + height - 154
        draw.rounded_rectangle((x, y, x + width, y + height), radius=30, fill="white", outline="#ccdee8", width=2)
        draw.rounded_rectangle((x + 22, y + 22, x + width - 22, divider - 22), radius=20, fill="#f3f9fc")

        if len(images) == 1:
            place(images[0], (x + 37, y + 31, width - 74, divider - y - 62))
        elif layout == "stacked":
            strip_height = min(150, (divider - y) // 4)
            strip_top = divider - strip_height - 36
            place(images[0], (x + 39, y + 34, width - 78, strip_top - y - 36))
            place(images[1], (x + 45, strip_top, width - 90, strip_height))
        else:
            center = x + width // 2
            half_width = width // 2 - 38
            labels_y = divider - 69
            draw.line((center, y + 66, center, labels_y - 12), fill="#dceaf0", width=2)
            for left, screenshot in zip((x + 36, center + 2), images, strict=True):
                place(screenshot, (left, y + 49, half_width, labels_y - y - 64))
                if label := screenshot.get("label"):
                    text(left + half_width // 2, labels_y, label, 24, half_width, color=SECONDARY, anchor="mt")

        draw.line((x + 30, divider, x + width - 30, divider), fill="#dfebf1", width=2)
        text(x + 32, divider + 18, card["title"], 37, width - 64, strong=True)
        for offset, line in enumerate(lines):
            text(x + 32, divider + 71 + offset * 36, line, 26, width - 64, color=SECONDARY)

    if callout := manifest.get("callout"):
        screenshot = callout.get("image")
        text(70, 1476, callout["text"], 28, 726 if screenshot else 1102, color=SECONDARY)
        if screenshot:
            place(screenshot, (826, 1463, 346, 64))
    if footer := manifest.get("footer"):
        draw.line((70, 1538, 1172, 1538), fill="#ccdee8", width=2)
        left, right = footer.get("left"), footer.get("right")
        if left:
            text(70, 1570, left, 29, 525 if right else 1102, strong=True)
        if right:
            text(1172, 1575, right, 27, 525 if left else 1102, color=LINK_MUTED, anchor="rt")

    return poster


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--font-regular", type=Path, required=True)
    parser.add_argument("--font-bold", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.output.suffix.lower() != ".png":
        parser.error("--output must end in .png")
    try:
        manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
        poster = compose(manifest, args.manifest.parent, args.font_regular, args.font_bold)
        poster.save(args.output, optimize=True)
    except (AttributeError, KeyError, OSError, TypeError, ValueError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
