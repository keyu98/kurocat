#!/usr/bin/env python3
"""Compose a link-free 3:4 desktop pet demo from 20 fps PNG sequences."""

import argparse
import json
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw

from compose_poster import (
    BLUE, HEIGHT, INK, LINE, OUTLINE, WIDTH, add_page_arguments, align_edge, make_page,
)

FPS = 20
MAX_BYTES = 20_000_000
STAGE = (74, 324, 1169, 1170)
LINK = re.compile(r"://|www[.．]|[a-z0-9-]+[.．][a-z]{2,}|官网|发布页|下载", re.I)


def check_text(manifest):
    values = [manifest["title"], manifest.get("subtitle"), manifest.get("footer", {}).get("left")]
    for segment in manifest["segments"]:
        values.extend((segment["title"], segment["caption"]))
    for value in values:
        if value and LINK.search(value):
            raise ValueError(f"Remove web links and promotional calls to action: {value!r}")


def framing(paths, focus):
    """Fix the camera for the whole action so breathing and jumping stay visible."""
    canvas = None
    boxes = []
    for path in paths:
        with Image.open(path) as image:
            canvas = canvas or image.size
            box = image.convert("RGBA").getchannel("A").getbbox()
            if not box or image.size != canvas:
                raise ValueError(f"{path}: empty frame or inconsistent canvas size")
            boxes.append(box)
    if focus is not None:
        cx, cy, scale = focus
        if scale <= 0:
            raise ValueError("Expected a positive scale")
        return cx, cy, scale
    left, top, right, bottom = zip(*boxes)
    x0, y0, x1, y1 = min(left), min(top), max(right), max(bottom)
    return (x0 + x1) / 2, (y0 + y1) / 2, min(970 / (x1 - x0), 760 / (y1 - y0))


def place_frame(page, path, camera, edge):
    cx, cy, scale = camera
    with Image.open(path) as source:
        image = source.convert("RGBA")
    box = image.getchannel("A").getbbox()
    pic = image.crop(box)
    size = (round(pic.width * scale), round(pic.height * scale))
    x, y = align_edge(round(621 + (box[0] - cx) * scale), round(747 + (box[1] - cy) * scale),
                      size, STAGE, edge)
    left, top, right, bottom = STAGE
    if x < left or y < top or x + size[0] > right or y + size[1] > bottom:
        raise ValueError(f"{path}: action outside the card, adjust focus")
    pic = pic.resize(size, Image.Resampling.LANCZOS)
    page.paste(pic, (x, y), pic)


def frames(manifest, shots, total, args):
    current = 0
    for index, (segment, paths) in enumerate(shots, 1):
        camera = framing(paths, segment.get("focus"))
        page, draw, text = make_page(manifest, args.font_regular, args.font_bold,
                                     args.font_medium, args.font_black, video=True)
        draw.rounded_rectangle((72, 322, 1170, 1440), radius=33, fill="white", outline=OUTLINE, width=2)
        draw.rectangle((110, 1170, 1132, 1172), fill=LINE)
        text(116, 1224, segment["title"], 62, 820, weight="bold", color=INK)
        text(1126, 1248, f"{index:02} / {len(shots):02}", 30, 175, weight="medium", anchor="rt")
        text(117, 1336, segment["caption"], 37, 1009)
        draw.rounded_rectangle((72, 1497, 1170, 1505), radius=4, fill=OUTLINE)
        for path in paths:
            frame = page.copy()
            place_frame(frame, path, camera, segment.get("edge"))
            current += 1
            end = 72 + int(1098 * current / total)
            ImageDraw.Draw(frame).rounded_rectangle((72, 1497, end, 1505), radius=4, fill=BLUE)
            yield frame.tobytes()


def compose(args):
    root = args.manifest.parent
    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    check_text(manifest)
    shots = [(s, sorted(root.glob(s["frames"]))) for s in manifest["segments"]]
    if not shots or any(len(paths) < 2 for _, paths in shots):
        raise ValueError("Each segment needs a sequence of at least two PNG frames")
    total = sum(len(paths) for _, paths in shots)
    command = [
        args.ffmpeg, "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{WIDTH}x{HEIGHT}", "-r", str(FPS), "-i", "pipe:0",
    ]
    if audio := manifest.get("audio"):
        command.extend(["-i", str(root / audio), "-map", "0:v:0", "-map", "1:a:0",
                        "-af", "apad", "-c:a", "aac", "-b:a", "128k"])
    command.extend([
        "-map_metadata", "-1", "-map_chapters", "-1", "-t", str(total / FPS),
        "-vf", "scale=1080:1440:flags=lanczos:out_color_matrix=bt709,format=yuv420p",
        "-c:v", "libx264", "-threads", "2", "-crf", str(args.crf), "-preset", "veryfast",
        "-maxrate", "4M", "-bufsize", "6M", "-colorspace", "bt709", "-color_trc", "bt709",
        "-color_primaries", "bt709", "-movflags", "+faststart",
    ])
    with TemporaryDirectory(dir=args.output.parent) as folder:
        output = Path(folder) / "demo.mp4"
        with subprocess.Popen([*command, str(output)], stdin=subprocess.PIPE) as encoder:
            with encoder.stdin:
                for data in frames(manifest, shots, total, args):
                    encoder.stdin.write(data)
            if encoder.wait():
                raise ValueError("FFmpeg failed")
        size = output.stat().st_size
        if not 0 < size < MAX_BYTES:
            raise ValueError(f"{size} bytes: shorten the demo or raise --crf to stay under 20 MB")
        output.replace(args.output)
        print(f"{total} frames, {total / FPS:g} s, {size} bytes")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    add_page_arguments(parser)
    parser.add_argument("--ffmpeg", default="ffmpeg")
    parser.add_argument("--crf", default=17, type=int)
    args = parser.parse_args()
    if args.output.suffix.lower() != ".mp4":
        parser.error("--output must end in .mp4")
    try:
        compose(args)
    except (AttributeError, KeyError, OSError, TypeError, ValueError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
