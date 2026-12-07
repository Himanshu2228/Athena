"""
Landscape 16:9 ASCII Animation: Kneeling Knight & Maiden (Full-Screen, No Code Panel)
"""

from __future__ import annotations

import argparse
import math
import subprocess
from pathlib import Path

import imageio_ffmpeg as iff
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

TAU = 2.0 * math.pi
W, H = 1280, 720
FPS = 30
DURATION = 11.93
FRAMES = int(round(FPS * DURATION))

# Full-screen 16:9 ASCII grid (no code panel)
COLS = 184
ROWS = 84
CELL_W = W / COLS
CELL_H = H / ROWS

RAMP = " .,:;+*?%S#@"

P_GUST = 4.0
P_HAIR = 1.65
P_SKIRT = 2.2
HAIR_AMP = 7.5
SKIRT_AMP = 9.5

FONT_PATH = Path(r"C:\Windows\Fonts\consola.ttf")
REF_VIDEO = Path(
    r"C:\Users\nidhi\.gemini\antigravity\brain\484d949c-f334-4f28-9d3c-c2a379d67bb3\.user_uploaded\media_1796200673586_b609675c.mp4"
)


def load_font(size: int) -> ImageFont.FreeTypeFont:
    if FONT_PATH.exists():
        return ImageFont.truetype(str(FONT_PATH), size)
    return ImageFont.load_default()


def extract_reference_art(video_path: Path):
    """
    Extract the art-only region (top 570px, excluding the divider/code panel)
    from frame 0 of the reference video, place it centered in a 16:9 canvas,
    and build smooth region masks for hair, skirt, red ribbon, and body sway.
    """
    reader = iff.read_frames(str(video_path))
    meta = next(reader)
    raw = next(reader)
    reader.close()

    vw, vh = meta["size"]
    ref = Image.frombytes("RGB", (vw, vh), raw).crop((0, 0, vw, 570))
    # Recover glyph stroke luminance before smoothing so ASCII density stays crisp
    ref_smooth = ref.filter(ImageFilter.MaxFilter(size=3)).filter(ImageFilter.GaussianBlur(radius=0.85))

    # Scale to fill full 720px height while preserving exact aspect ratio (478:570 -> ~604x720)
    target_h = H
    target_w = int(round(vw * (target_h / 570.0)))
    ref_scaled = ref_smooth.resize((target_w, target_h), Image.Resampling.LANCZOS)

    canvas = Image.new("RGB", (W, H), (8, 8, 11))
    x_off = (W - target_w) // 2
    canvas.paste(ref_scaled, (x_off, 0))

    # Feather the left/right edges of the pasted art smoothly into the 16:9 night sky
    arr = np.asarray(canvas, dtype=np.float32)
    xx = np.arange(W, dtype=np.float32)[None, :]
    fade = 44.0
    left_alpha = np.clip((xx - x_off) / fade, 0.0, 1.0)
    right_alpha = np.clip((x_off + target_w - xx) / fade, 0.0, 1.0)
    edge_mask = np.minimum(left_alpha, right_alpha)[..., None]
    bg = np.array([8.0, 8.0, 11.0], dtype=np.float32)
    arr = bg * (1.0 - edge_mask) + arr * edge_mask

    # Region masks in 1280x720 space (mapped to the centered figure)
    cx = W * 0.5
    yy_g, xx_g = np.mgrid[0:H, 0:W]

    def oval_mask(mx, my, rx, ry):
        d2 = ((xx_g - (cx + mx)) / rx) ** 2 + ((yy_g - my) / ry) ** 2
        return np.clip(1.0 - d2, 0.0, 1.0).astype(np.float32)

    # Hair streams to the right of the maiden's head
    w_hair = oval_mask(135, 250, 145, 78)
    # Skirt billows outward to the right & down
    w_skirt = oval_mask(115, 495, 130, 145)
    # Red ribbon flutters to the right of the sword hilt
    w_ribbon = oval_mask(-105, 195, 85, 36)
    # Subtle breathing sway on the kneeling figures
    w_body = oval_mask(10, 410, 210, 220)

    return arr, w_hair, w_skirt, w_ribbon, w_body, x_off, target_w


def bilinear_sample(arr: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    h, w = arr.shape[:2]
    u0 = np.floor(u).astype(np.int32)
    v0 = np.floor(v).astype(np.int32)
    du = (u - u0)[..., None] if arr.ndim == 3 else (u - u0)
    dv = (v - v0)[..., None] if arr.ndim == 3 else (v - v0)

    u0c = np.clip(u0, 0, w - 1)
    u1c = np.clip(u0 + 1, 0, w - 1)
    v0c = np.clip(v0, 0, h - 1)
    v1c = np.clip(v0 + 1, 0, h - 1)

    return (
        arr[v0c, u0c] * (1.0 - du) * (1.0 - dv)
        + arr[v0c, u1c] * du * (1.0 - dv)
        + arr[v1c, u0c] * (1.0 - du) * dv
        + arr[v1c, u1c] * du * dv
    )


def wind_shift(t: float, u: np.ndarray, v: np.ndarray, w_hair: np.ndarray, w_skirt: np.ndarray, w_ribbon: np.ndarray, w_body: np.ndarray):
    gust = 0.7 + 0.3 * math.sin(TAU * t / P_GUST + 0.7)
    wh = bilinear_sample(w_hair, u, v)
    ws = bilinear_sample(w_skirt, u, v)
    wr = bilinear_sample(w_ribbon, u, v)
    wb = bilinear_sample(w_body, u, v)

    # Hair wave
    ph = TAU * (t / P_HAIR - (u - 640.0) / 180.0) + (v - 220.0) / 110.0
    dv = wh * gust * HAIR_AMP * (np.sin(ph) + 0.3 * np.sin(2.0 * ph))
    du = wh * gust * 0.45 * HAIR_AMP * (0.5 + 0.5 * np.sin(ph - 0.6))

    # Skirt billow
    ps = TAU * (t / P_SKIRT - (v - 380.0) / 165.0 - (u - 710.0) / 380.0)
    du = du + ws * gust * SKIRT_AMP * (0.5 + 0.5 * np.sin(ps)) * 0.75
    dv = dv + ws * 2.5 * np.sin(ps + 0.5)

    # Red ribbon flutter
    pr = TAU * (t / 1.15 - (u - 480.0) / 90.0)
    du = du + wr * gust * 4.5 * (0.4 + 0.6 * np.sin(pr))
    dv = dv + wr * gust * 7.5 * np.sin(pr + 0.4)

    # Subtle breathing sway
    dv = dv + wb * math.sin(TAU * t / 3.0) * 1.8
    du = du + wb * math.sin(TAU * t / 6.0) * 1.1
    return du, dv


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--preview", type=str, default="", help="Render single preview PNG and exit")
    parser.add_argument("--out", type=str, default="knight_maiden_landscape.mp4", help="Output MP4 path")
    parser.add_argument("--frames", type=int, default=FRAMES, help="Number of frames to render")
    args = parser.parse_args()

    out_dir = Path(__file__).parent
    base_arr, w_hair, w_skirt, w_ribbon, w_body, x_off, art_w = extract_reference_art(REF_VIDEO)

    gy, gx = np.mgrid[0:ROWS, 0:COLS]
    u_grid = (gx + 0.5) * (W / COLS)
    v_grid = (gy + 0.5) * (H / ROWS)

    # Extend wildflowers & grass naturally into the left/right 16:9 wings
    rng = np.random.default_rng(2026)
    side_flowers = []
    for _ in range(36):
        if rng.random() < 0.5:
            fc = int(rng.integers(2, max(4, int((x_off + 24) / CELL_W))))
        else:
            fc = int(rng.integers(min(COLS - 4, int((x_off + art_w - 24) / CELL_W)), COLS - 2))
        fr = int(rng.integers(ROWS - 18, ROWS - 2))
        is_gold = rng.random() < 0.38
        side_flowers.append((fc, fr, is_gold, float(rng.uniform(0, TAU))))

    # Subtle grass in the left/right 16:9 wings
    side_grass = []
    for c in range(COLS):
        px = c * CELL_W
        if x_off + 12 < px < x_off + art_w - 12:
            continue
        for r in range(ROWS - 14, ROWS):
            if rng.random() < 0.42:
                side_grass.append((c, r, int(rng.integers(26, 48))))

    stars = [
        (int(rng.integers(2, COLS - 2)), int(rng.integers(2, 30)), float(rng.uniform(0, TAU)))
        for _ in range(44)
    ]

    ascii_font = load_font(max(8, int(CELL_H * 1.05)))
    ramp_len = len(RAMP) - 1

    def render_frame(frame_idx: int) -> Image.Image:
        t = frame_idx / FPS
        du, dv = wind_shift(t, u_grid, v_grid, w_hair, w_skirt, w_ribbon, w_body)
        sampled = bilinear_sample(base_arr, u_grid - du, v_grid - dv)
        lum = 0.299 * sampled[..., 0] + 0.587 * sampled[..., 1] + 0.114 * sampled[..., 2]

        canvas = Image.new("RGB", (W, H), (8, 8, 11))
        draw = ImageDraw.Draw(canvas)

        # 1. Subtle twinkling night stars across the full 16:9 sky
        for sc, sr, sphase in stars:
            tw = 0.35 + 0.65 * (0.5 + 0.5 * math.sin(t * 2.0 + sphase))
            b = int(38 + tw * 78)
            ch = "+" if tw > 0.88 else "."
            draw.text((sc * CELL_W, sr * CELL_H), ch, font=ascii_font, fill=(b, b, b + 10))

        # 2. Main centered Knight & Maiden ASCII scene
        for r in range(ROWS):
            py = r * CELL_H
            for c in range(COLS):
                l_val = lum[r, c]
                if l_val < 26.0:
                    continue
                idx = min(ramp_len, max(1, int(((l_val - 18.0) / 178.0) * ramp_len)))
                ch = RAMP[idx]
                rgb = (
                    int(min(255, sampled[r, c, 0] * 1.32)),
                    int(min(255, sampled[r, c, 1] * 1.32)),
                    int(min(255, sampled[r, c, 2] * 1.32)),
                )
                draw.text((c * CELL_W, py), ch, font=ascii_font, fill=rgb)

        # 3. Seamless grass & swaying wildflowers in the 16:9 meadow wings
        for gc, gr, gshade in side_grass:
            draw.text((gc * CELL_W, gr * CELL_H), ",", font=ascii_font, fill=(gshade, gshade + 10, gshade - 6))

        sway = math.sin(TAU * t / P_GUST) * 0.8
        for fc, fr, is_gold, fphase in side_flowers:
            dx = int(round(math.sin(t * 2.3 + fphase) * 0.5 + sway))
            cx = (fc + dx) * CELL_W
            cy = fr * CELL_H
            petal_col = (224, 186, 68) if is_gold else (216, 218, 226)
            core_col = (245, 212, 92) if is_gold else (238, 198, 72)
            draw.text((cx, cy - CELL_H * 0.7), "*", font=ascii_font, fill=petal_col)
            draw.text((cx - CELL_W * 0.7, cy), "*", font=ascii_font, fill=petal_col)
            draw.text((cx + CELL_W * 0.7, cy), "*", font=ascii_font, fill=petal_col)
            draw.text((cx, cy), "o", font=ascii_font, fill=core_col)

        return canvas

    if args.preview:
        img = render_frame(0)
        img.save(args.preview)
        print(f"Saved preview frame: {args.preview}")
        return

    silent_mp4 = out_dir / "_silent.mp4"
    final_mp4 = out_dir / args.out
    writer = iff.write_frames(
        str(silent_mp4),
        (W, H),
        fps=FPS,
        codec="libx264",
        quality=8,
        pix_fmt_in="rgb24",
    )
    writer.send(None)
    for i in range(args.frames):
        frame = render_frame(i)
        writer.send(np.asarray(frame, dtype=np.uint8).tobytes())
        if (i + 1) % 30 == 0 or i + 1 == args.frames:
            print(f"Rendered {i + 1}/{args.frames} frames")
    writer.close()

    ffmpeg_exe = iff.get_ffmpeg_exe()
    if REF_VIDEO.exists():
        cmd = [
            ffmpeg_exe, "-y",
            "-i", str(silent_mp4),
            "-i", str(REF_VIDEO),
            "-map", "0:v:0",
            "-map", "1:a:0?",
            "-c:v", "copy",
            "-c:a", "aac",
            "-shortest",
            str(final_mp4),
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        silent_mp4.unlink(missing_ok=True)
    else:
        silent_mp4.replace(final_mp4)

    print(f"Saved video: {final_mp4}")


if __name__ == "__main__":
    main()
