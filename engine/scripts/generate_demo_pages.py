"""Generate 3 crisp, open-license (CC0) Japanese manga sample pages for the offline Demo Reader.

Each page features authentic Japanese manga visual craft:
- Multi-panel black ink frames with clean gutters
- Screentone halftone dot patterns, speedlines, and dramatic silhouettes
- Crisp white speech bubbles with black outlines & tails
- Real vertical Japanese dialogue rendered with Windows Yu Gothic / Meiryo (or clean fallback)
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT_DIR = Path(__file__).resolve().parents[2] / "extension" / "public" / "samples"
WIDTH = 900
HEIGHT = 1280


def load_jp_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        Path("C:/Windows/Fonts/YuGothB.ttc"),
        Path("C:/Windows/Fonts/meiryob.ttc"),
        Path("C:/Windows/Fonts/msgothic.ttc"),
        Path("C:/Windows/Fonts/BIZ-UDGothicB.ttc"),
    ]
    for path in candidates:
        if path.exists():
            return ImageFont.truetype(str(path), size=size)
    return ImageFont.load_default()


def draw_halftone(
    draw: ImageDraw.ImageDraw,
    box: tuple[int, int, int, int],
    step: int = 10,
    radius: int = 2,
    color: tuple[int, int, int] = (58, 58, 56),
) -> None:
    x1, y1, x2, y2 = box
    for row, y in enumerate(range(y1 + 6, y2 - 4, step)):
        offset = (step // 2) if (row % 2 == 1) else 0
        for x in range(x1 + 6 + offset, x2 - 4, step):
            draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=color)


def draw_speedlines(
    draw: ImageDraw.ImageDraw,
    box: tuple[int, int, int, int],
    cx: int,
    cy: int,
    count: int = 56,
    inner_r: int = 110,
) -> None:
    x1, y1, x2, y2 = box
    max_r = int(math.hypot(x2 - x1, y2 - y1))
    for i in range(count):
        angle = (2 * math.pi * i) / count
        sx = cx + int(math.cos(angle) * inner_r)
        sy = cy + int(math.sin(angle) * inner_r)
        ex = cx + int(math.cos(angle) * max_r)
        ey = cy + int(math.sin(angle) * max_r)
        # Clamp roughly by drawing inside a cropped layer or simple line clipped by panel border later
        draw.line((sx, sy, ex, ey), fill=(26, 26, 25), width=2 if i % 3 == 0 else 1)


def draw_vertical_jp_bubble(
    draw: ImageDraw.ImageDraw,
    cx: int,
    cy: int,
    rx: int,
    ry: int,
    text: str,
    tail_dir: str = "bl",
) -> None:
    # Draw tail first
    if tail_dir == "bl":
        tail = [(cx - rx // 3, cy + ry - 12), (cx - rx // 2 - 22, cy + ry + 26), (cx - rx // 8, cy + ry - 4)]
    elif tail_dir == "br":
        tail = [(cx + rx // 3, cy + ry - 12), (cx + rx // 2 + 22, cy + ry + 26), (cx + rx // 8, cy + ry - 4)]
    else:
        tail = [(cx - 12, cy + ry - 8), (cx, cy + ry + 24), (cx + 12, cy + ry - 8)]

    draw.polygon(tail, fill=(255, 255, 255), outline=(14, 14, 13))
    draw.ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=(255, 255, 255), outline=(14, 14, 13), width=4)
    # Clean interior over tail seam
    draw.ellipse((cx - rx + 4, cy - ry + 4, cx + rx - 4, cy + ry - 4), fill=(255, 255, 255))

    # Split Japanese string into 2 vertical columns (right-to-left)
    font = load_jp_font(23)
    mid = (len(text) + 1) // 2
    cols = [text[:mid], text[mid:]] if len(text) > 7 else [text]

    col_spacing = 32
    char_step = 26
    total_w = (len(cols) - 1) * col_spacing

    for col_idx, col_text in enumerate(cols):
        # Japanese vertical text reads right-to-left: col 0 is rightmost
        x = cx + (total_w // 2) - col_idx * col_spacing - 11
        col_h = len(col_text) * char_step
        start_y = cy - col_h // 2
        for char_idx, ch in enumerate(col_text):
            # Rotate horizontal ellipsis / punctuation cleanly for vertical look
            display_ch = "︙" if ch == "…" else ch
            draw.text((x, start_y + char_idx * char_step), display_ch, fill=(16, 16, 15), font=font)


def render_page_station() -> Image.Image:
    """Page 1: Midnight Station (深夜のホーム) — moody rain & platform lights."""
    img = Image.new("RGB", (WIDTH, HEIGHT), (247, 245, 240))
    draw = ImageDraw.Draw(img)

    # Panel 1 (Top wide): Rainy station platform at night
    p1 = (36, 40, 864, 460)
    draw.rectangle(p1, fill=(32, 34, 38), outline=(14, 14, 13), width=5)
    draw_halftone(draw, (36, 40, 864, 240), step=11, radius=2, color=(64, 66, 72))
    # Station canopy & glowing lamp halos
    draw.polygon([(36, 120), (864, 185), (864, 205), (36, 155)], fill=(18, 18, 18))
    for lx in (180, 440, 710):
        draw.ellipse((lx - 26, 175, lx + 26, 227), fill=(215, 213, 205))
        draw.ellipse((lx - 10, 191, lx + 10, 211), fill=(248, 247, 242))
    # Train vanishing lines & silhouette
    draw.polygon([(36, 365), (864, 330), (864, 460), (36, 460)], fill=(54, 54, 52))
    for rx in range(60, 850, 28):
        draw.line((rx, 60, rx - 30, 440), fill=(120, 122, 126), width=1)
    # Character silhouette waiting
    draw.ellipse((410, 275, 456, 325), fill=(18, 18, 18))
    draw.polygon([(392, 460), (408, 326), (458, 326), (476, 460)], fill=(18, 18, 18))
    draw.rectangle(p1, outline=(14, 14, 13), width=5)

    # Panel 2 (Mid-right): Close-up under umbrella
    p2 = (462, 488, 864, 860)
    draw.rectangle(p2, fill=(142, 142, 138), outline=(14, 14, 13), width=5)
    draw_halftone(draw, p2, step=9, radius=2, color=(92, 92, 88))
    draw.pieslice((520, 620, 820, 880), 180, 360, fill=(28, 28, 28))
    draw.line((670, 620, 670, 856), fill=(16, 16, 15), width=5)
    draw.rectangle(p2, outline=(14, 14, 13), width=5)

    # Panel 3 (Mid-left): Sky clearing over streetlamp
    p3 = (36, 488, 438, 860)
    draw.rectangle(p3, fill=(182, 182, 176), outline=(14, 14, 13), width=5)
    draw_halftone(draw, (36, 488, 438, 670), step=10, radius=2, color=(122, 122, 118))
    draw.line((90, 560, 380, 610), fill=(24, 24, 24), width=3)
    draw.line((90, 595, 380, 640), fill=(24, 24, 24), width=2)
    draw.rectangle((355, 520, 372, 860), fill=(24, 24, 24))
    draw.rectangle(p3, outline=(14, 14, 13), width=5)

    # Panel 4 (Bottom wide): Tokyo skyline & wet pavement reflections
    p4 = (36, 888, 864, 1240)
    draw.rectangle(p4, fill=(44, 44, 46), outline=(14, 14, 13), width=5)
    buildings = [(60, 990, 140), (155, 940, 235), (255, 1010, 340), (540, 960, 635), (655, 920, 750), (765, 985, 845)]
    for bx1, by1, bx2 in buildings:
        draw.rectangle((bx1, by1, bx2, 1170), fill=(20, 20, 20))
        for wy in range(by1 + 16, 1150, 24):
            for wx in range(bx1 + 14, bx2 - 14, 22):
                if (wx + wy) % 3 != 0:
                    draw.rectangle((wx, wy, wx + 10, wy + 12), fill=(215, 212, 202))
    draw.rectangle((36, 1170, 864, 1240), fill=(72, 72, 70))
    draw.rectangle(p4, outline=(14, 14, 13), width=5)

    # Speech bubbles in authentic RTL top-to-bottom manga order
    draw_vertical_jp_bubble(draw, 695, 175, 115, 102, "終電、もう行っちゃったよ…", tail_dir="bl")
    draw_vertical_jp_bubble(draw, 210, 195, 115, 98, "大丈夫。朝まで歩こう。", tail_dir="br")
    draw_vertical_jp_bubble(draw, 650, 600, 112, 95, "ほら、雨が上がってきた！", tail_dir="bl")
    draw_vertical_jp_bubble(draw, 225, 1025, 120, 96, "この街、まだ眠らないな。", tail_dir="br")
    return img


def render_page_dojo() -> Image.Image:
    """Page 2: Dojo Duel (道場の決闘) — dynamic speedlines & katana clash."""
    img = Image.new("RGB", (WIDTH, HEIGHT), (247, 245, 240))
    draw = ImageDraw.Draw(img)

    # Panel 1 (Top-right)
    p1 = (460, 40, 864, 480)
    draw.rectangle(p1, fill=(134, 134, 130), outline=(14, 14, 13), width=5)
    draw_halftone(draw, p1, step=8, radius=2, color=(82, 82, 78))
    draw.line((490, 440, 830, 260), fill=(18, 18, 18), width=10)
    draw.line((490, 440, 830, 260), fill=(235, 235, 232), width=3)
    draw.rectangle(p1, outline=(14, 14, 13), width=5)

    # Panel 2 (Top-left)
    p2 = (36, 40, 436, 480)
    draw.rectangle(p2, fill=(58, 58, 56), outline=(14, 14, 13), width=5)
    # Wooden dojo tatami & shoji grid
    for gx in range(76, 420, 56):
        draw.line((gx, 44, gx, 476), fill=(95, 95, 92), width=2)
    for gy in range(96, 460, 56):
        draw.line((40, gy, 432, gy), fill=(95, 95, 92), width=2)
    draw.rectangle(p2, outline=(14, 14, 13), width=5)

    # Panel 3 (Center dramatic action slash with speedlines)
    p3 = (36, 510, 864, 910)
    panel_layer = Image.new("RGB", (828, 400), (176, 176, 172))
    pdraw = ImageDraw.Draw(panel_layer)
    draw_speedlines(pdraw, (0, 0, 828, 400), 414, 200, count=64, inner_r=95)
    # Dramatic diagonal slash flash (silver-toned so white speech bubble stays distinct)
    pdraw.polygon([(0, 350), (828, 55), (828, 118), (0, 390)], fill=(206, 205, 200))
    img.paste(panel_layer, (36, 510))
    draw.rectangle(p3, outline=(14, 14, 13), width=6)

    # Panel 4 (Bottom impact)
    p4 = (36, 940, 864, 1240)
    draw.rectangle(p4, fill=(36, 36, 35), outline=(14, 14, 13), width=5)
    draw_halftone(draw, (36, 940, 864, 1100), step=10, radius=2, color=(68, 68, 66))
    # Fallen wooden bokken silhouette
    draw.line((310, 1190, 740, 1135), fill=(225, 222, 214), width=8)
    draw.rectangle(p4, outline=(14, 14, 13), width=5)

    draw_vertical_jp_bubble(draw, 675, 165, 112, 95, "その構え…本気か！？", tail_dir="bl")
    draw_vertical_jp_bubble(draw, 225, 185, 118, 102, "迷いを捨てろ！刃を見ろ！", tail_dir="br")
    draw_vertical_jp_bubble(draw, 685, 650, 112, 94, "見えた…一瞬の隙！", tail_dir="bl")
    draw_vertical_jp_bubble(draw, 225, 1075, 108, 92, "勝負あり！！", tail_dir="br")
    return img


def render_page_rooftop() -> Image.Image:
    """Page 3: Rooftop Signal (屋上の電波) — radio tower & sci-fi thriller."""
    img = Image.new("RGB", (WIDTH, HEIGHT), (247, 245, 240))
    draw = ImageDraw.Draw(img)

    # Panel 1 (Top wide): Radio tower against clouds
    p1 = (36, 40, 864, 450)
    draw.rectangle(p1, fill=(154, 156, 158), outline=(14, 14, 13), width=5)
    draw_halftone(draw, p1, step=10, radius=2, color=(108, 110, 114))
    # Lattice radio tower silhouette
    draw.polygon([(450, 75), (390, 448), (510, 448)], outline=(18, 18, 18), width=5)
    for ty in range(130, 440, 48):
        spread = int((ty - 75) * 0.16)
        draw.line((450 - spread, ty, 450 + spread, ty), fill=(18, 18, 18), width=3)
    # Signal rings
    for r in (42, 74, 108):
        draw.arc((450 - r, 85 - r, 450 + r, 85 + r), 200, 340, fill=(24, 24, 24), width=3)
    draw.rectangle(p1, outline=(14, 14, 13), width=5)

    # Panel 2 (Mid): Static oscilloscope band
    p2 = (36, 478, 864, 835)
    draw.rectangle(p2, fill=(38, 40, 42), outline=(14, 14, 13), width=5)
    pts = []
    for x in range(52, 848, 12):
        amp = 64 if (280 < x < 620) else 18
        y = 656 + int(math.sin(x * 0.18) * amp * math.cos(x * 0.05))
        pts.append((x, y))
    draw.line(pts, fill=(236, 234, 228), width=3)
    draw.rectangle(p2, outline=(14, 14, 13), width=5)

    # Panel 3 (Bottom-left & Bottom-right)
    p3 = (460, 864, 864, 1240)
    draw.rectangle(p3, fill=(122, 122, 118), outline=(14, 14, 13), width=5)
    draw_halftone(draw, p3, step=9, radius=2, color=(74, 74, 72))
    draw.rectangle(p3, outline=(14, 14, 13), width=5)

    p4 = (36, 864, 436, 1240)
    draw.rectangle(p4, fill=(48, 48, 50), outline=(14, 14, 13), width=5)
    # Upload progress bar graphic inside panel artwork
    draw.rectangle((72, 1140, 398, 1172), outline=(235, 232, 224), width=3)
    draw.rectangle((78, 1146, 320, 1166), fill=(235, 232, 224))
    draw.rectangle(p4, outline=(14, 14, 13), width=5)

    draw_vertical_jp_bubble(draw, 690, 185, 118, 98, "応答せよ、こちら屋上班！", tail_dir="bl")
    draw_vertical_jp_bubble(draw, 215, 210, 122, 102, "ノイズが強すぎる…聞こえない！", tail_dir="br")
    draw_vertical_jp_bubble(draw, 665, 995, 122, 102, "周波数を七四・二に合わせろ！", tail_dir="bl")
    draw_vertical_jp_bubble(draw, 228, 995, 120, 100, "繋がった！データ送信開始！", tail_dir="br")
    return img


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    pages = {
        "page-01-station.png": render_page_station(),
        "page-02-dojo.png": render_page_dojo(),
        "page-03-rooftop.png": render_page_rooftop(),
    }
    for name, img in pages.items():
        target = OUT_DIR / name
        img.save(target, format="PNG", optimize=True)
        print(f"Generated {target} ({img.width}x{img.height})")


if __name__ == "__main__":
    main()
