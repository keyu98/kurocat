#!/usr/bin/env python3
"""Compose a 1242 × 1656 PNG from screenshots described by a JSON manifest."""

import argparse
import json
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageOps


WIDTH, HEIGHT = 1242, 1656
INK = "#21394b"
SECONDARY = "#4c6b82"
BLUE = "#3688b8"
LINE = "#e0edf5"
OUTLINE = "#c8e0ef"
LINK_MUTED = "#8aa6b8"


def card_frames(count):
    if count == 1:
        return [(72, 322, 1098, 1116)]
    if count == 2:
        return [(72, y, 1098, 540) for y in (322, 898)]
    frames = [(72, 322, 533, 540), (637, 322, 533, 540)]
    if count == 3:
        return frames + [(354, 898, 533, 540)]
    return frames + [(72, 898, 533, 540), (637, 898, 533, 540)]


def align_edge(x, y, size, bounds, edge):
    left, top, right, bottom = bounds
    width, height = size
    if edge not in (None, "left", "right", "top", "bottom"):
        raise ValueError(f"Unknown edge: {edge}")
    if edge == "left":
        x = left
    if edge == "right":
        x = right - width
    if edge == "top":
        y = top
    if edge == "bottom":
        y = bottom - height
    return x, y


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


def make_page(manifest, regular, bold, medium=None, black=None, *, video=False):
    poster = Image.new("RGB", (WIDTH, HEIGHT), "#f2f8fc")
    draw = ImageDraw.Draw(poster)
    fonts = {"regular": regular, "medium": medium or regular, "bold": bold, "black": black or bold}

    @lru_cache(maxsize=None)
    def font(path, size):
        return ImageFont.truetype(str(path), size)

    def text(x, y, value, size, max_width, *, weight="regular", color=SECONDARY, anchor="lt"):
        if not isinstance(value, str) or not value.strip() or value.splitlines() != [value]:
            raise ValueError(f"Expected a single line of text, got {value!r}")
        chosen = font(fonts[weight], size)
        if draw.textlength(value, font=chosen) > max_width + 1:
            raise ValueError(f"Shorten text to fit its slot: {value!r}")
        draw.text((x, y), value, fill=color, font=chosen, anchor=anchor)

    text(72, 113, manifest["title"], 77, 1098, weight="black", color=INK)
    if subtitle := manifest.get("subtitle"):
        text(72, 217, subtitle, 34, 1098)
    draw.rounded_rectangle((72, 282, 254, 290), radius=4, fill=BLUE)
    footer = manifest.get("footer", {})
    right = None if video else footer.get("right")
    if left := footer.get("left"):
        text(72, 1563, left, 31, 525 if right else 1098, weight="medium")
    if right:
        text(1170, 1569, right, 25, 525 if left else 1098, color=LINK_MUTED, anchor="rt")
    return poster, draw, text


def compose(manifest, source_dir, regular, bold, medium=None, black=None):
    cards = manifest["cards"]
    if not isinstance(cards, list) or not 1 <= len(cards) <= 4:
        raise ValueError("Expected one to four cards per poster")
    poster, draw, text = make_page(manifest, regular, bold, medium, black)

    def place(spec, rect):
        screenshot = load_screenshot(spec, source_dir)
        x, y, width, height = rect
        fitted = ImageOps.contain(screenshot, (width, height), Image.Resampling.LANCZOS)
        position = align_edge(
            x + (width - fitted.width) // 2, y + (height - fitted.height) // 2,
            fitted.size, (x, y, x + width, y + height), spec.get("edge"),
        )
        poster.paste(fitted, position, fitted)
        if spec.get("tone") == "light":
            radius = round(10 * fitted.width / screenshot.width)
            draw.rounded_rectangle(
                (position[0], position[1], position[0] + fitted.width - 1, position[1] + fitted.height - 1),
                radius=radius, outline="#8cb9d4", width=2,
            )

    for card, (x, y, width, height) in zip(cards, card_frames(len(cards)), strict=True):
        lines, images = card["lines"], card["images"]
        if not isinstance(lines, list) or not 1 <= len(lines) <= 2:
            raise ValueError(f"{card['title']}: expected one or two caption lines")
        if not isinstance(images, list) or not 1 <= len(images) <= 2:
            raise ValueError(f"{card['title']}: expected one or two screenshots")
        layout = card.get("layout", "side-by-side")
        if layout not in ("side-by-side", "stacked") or (layout == "stacked" and len(images) != 2):
            raise ValueError(f"{card['title']}: stacked layout requires two screenshots")

        divider = y + height - 161
        draw.rounded_rectangle((x, y, x + width, y + height), radius=33, fill="white", outline=OUTLINE, width=2)
        draw.rectangle((x + 33, divider, x + width - 33, divider + 1), fill=LINE)

        if len(images) == 1:
            edge = images[0].get("edge")
            if edge:
                top = y + (2 if edge == "top" else 15)
                end = divider if edge == "bottom" else top + height - 190
                place(images[0], (x + 2, top, width - 3, end - top))
            else:
                place(images[0], (x + 26, y + 23, width - 52, height - 202))
        elif layout == "stacked":
            strip_height = min(150, (divider - y) // 4)
            strip_top = divider - strip_height - 36
            place(images[0], (x + 39, y + 34, width - 78, strip_top - y - 36))
            place(images[1], (x + 45, strip_top, width - 90, strip_height))
        else:
            half = width // 2
            draw.rectangle((x + half, y + 95, x + half + 1, divider - 71), fill=LINE)
            for j, screenshot in enumerate(images):
                left = x + 22 + j * (half - 20)
                if screenshot.get("edge"):
                    rect = (x + 2 + j * (half - 1), y + 46, half - 2, height - 271)
                else:
                    rect = (left, y + 46, half - 26, height - 271)
                place(screenshot, rect)
                if label := screenshot.get("label"):
                    text(left + half // 2 - 12, divider - 48, label, 23, half - 26, weight="medium", anchor="mt")

        text(x + 33, divider + 24, card["title"], 42, width - 65, weight="bold", color=INK)
        for offset, line in enumerate(lines):
            text(x + 34, divider + 78 + offset * 37, line, 31, width - 65)

    if callout := manifest.get("callout"):
        screenshot = callout.get("image")
        text(70, 1476, callout["text"], 28, 726 if screenshot else 1102, color=SECONDARY)
        if screenshot:
            place(screenshot, (826, 1463, 346, 64))

    return poster


def add_page_arguments(parser):
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--font-regular", type=Path, required=True)
    parser.add_argument("--font-bold", type=Path, required=True)
    parser.add_argument("--font-medium", type=Path)
    parser.add_argument("--font-black", type=Path)
    parser.add_argument("--output", type=Path, required=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    add_page_arguments(parser)
    args = parser.parse_args()
    if args.output.suffix.lower() != ".png":
        parser.error("--output must end in .png")
    try:
        manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
        poster = compose(manifest, args.manifest.parent, args.font_regular, args.font_bold,
                         args.font_medium, args.font_black)
        poster.save(args.output, optimize=True)
    except (AttributeError, KeyError, OSError, TypeError, ValueError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
