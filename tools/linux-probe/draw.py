#!/usr/bin/env python3
"""Draws what `linux-probe read` reported over a screenshot of the session, so
the rectangles can be checked by eye: red the caret, blue the word, green the box.

    draw.py SHOT.png READ.json OUT.png [--window]   (--window draws the window-relative ones,
                                                       offset by the frame's screen position)
"""
import json
import sys

from PIL import Image, ImageDraw


def main():
    shot, data, out = sys.argv[1:4]
    window = "--window" in sys.argv
    r = json.load(open(data))
    img = Image.open(shot).convert("RGB")
    d = ImageDraw.Draw(img)
    dx = dy = 0
    if window and r.get("frame_screen"):
        dx, dy = r["frame_screen"][0], r["frame_screen"][1]
    suffix = "_window" if window else "_screen"
    for key, colour in (("box", (0, 170, 0)), ("word", (0, 90, 255)), ("caret", (230, 0, 0))):
        x, y, w, h = r[key + suffix]
        d.rectangle([x + dx, y + dy, x + dx + max(w, 1), y + dy + max(h, 1)], outline=colour, width=2)
    img.save(out)
    print(out, img.size)


if __name__ == "__main__":
    main()
