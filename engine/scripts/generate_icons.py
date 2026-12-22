"""Generate crisp KomaLens-AI vermilion hanko-seal icons (16, 48, 128) for Chrome MV3."""

from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = Path(__file__).resolve().parents[2] / "extension" / "public" / "icons"


def load_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in (
        Path("C:/Windows/Fonts/YuGothB.ttc"),
        Path("C:/Windows/Fonts/meiryob.ttc"),
        Path("C:/Windows/Fonts/arialbd.ttf"),
    ):
        if path.exists():
            return ImageFont.truetype(str(path), size=size)
    return ImageFont.load_default()


def make_icon(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), (248, 245, 238, 255))
    draw = ImageDraw.Draw(img)
    pad = max(1, size // 12)
    border = max(2, size // 14)
    # Vermilion hanko square seal frame
    draw.rectangle(
        (pad, pad, size - pad - 1, size - pad - 1),
        fill=(248, 245, 238, 255),
        outline=(217, 56, 41, 255),
        width=border,
    )
    font = load_font(int(size * 0.54))
    glyph = "駒" if size >= 32 else "K"
    bbox = draw.textbbox((0, 0), glyph, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    tx = (size - tw) // 2 - bbox[0]
    ty = (size - th) // 2 - bbox[1]
    draw.text((tx, ty), glyph, fill=(217, 56, 41, 255), font=font)
    return img


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for sz in (16, 48, 128):
        target = OUT_DIR / f"icon-{sz}.png"
        make_icon(sz).save(target, format="PNG")
        print(f"Generated {target}")


if __name__ == "__main__":
    main()
