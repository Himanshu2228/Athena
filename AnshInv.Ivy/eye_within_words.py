#!/usr/bin/env python3
"""
PROJECT: THE EYE WITHIN WORDS — Still Dual-Eye Generative Typography
====================================================================
Full-screen generative typography artwork filled edge-to-edge with readable
meaningful words and quotes forming two stable, still, naturally blinking
human eyes centered to fit any desktop or laptop display.

Controls:
  SPACE : Trigger an immediate blink
  B     : Enable or disable automatic blinking
  C     : Change the color palette
  R     : Regenerate a new arrangement of meaningful quotes
  H     : Show or hide keyboard instructions
  ESC   : Close the application safely
"""

import argparse
import ctypes
import math
import os
import random
import sys
import time
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
import pygame


# ============================================================================
# 1. MEANINGFUL QUOTES & POETIC VOCABULARY
# ============================================================================

SIGNATURE_QUOTES = [
    "we are made of stars",
    "look beyond what you see",
    "every thought leaves a trace",
    "the universe lives within us",
    "beauty exists in the details",
    "we become what we believe",
    "silence has its own language",
    "nothing is ever truly invisible",
    "your perception creates your world",
    "the truth hides between the lines",
    "every ending begins somewhere",
    "consciousness observing itself",
    "there is more than meets the eye",
    "even darkness carries meaning",
    "wonder is a form of intelligence",
    "the world is written in patterns",
    "what you seek is seeking you",
    "everything is connected",
    "look closer",
    "stay curious",
]

ADDITIONAL_POETIC_QUOTES = [
    "light remembers where it has been",
    "every question opens an unseen door",
    "we are the universe becoming aware",
    "in stillness the hidden becomes clear",
    "meaning blooms where attention rests",
    "time is a river of quiet revelations",
    "beneath every surface lies another sky",
    "words are the architecture of thought",
    "to truly see is to be transformed",
    "infinite worlds inside a single glance",
    "memory is starlight traveling through mind",
    "the observer and the observed are one",
    "clarity arrives when the mind grows quiet",
    "every heartbeat echoes across eternity",
    "dreams are letters from the unseen self",
    "curiosity is the compass of the soul",
    "shadows only prove the presence of light",
    "vision begins where certainty ends",
    "all things are woven from the same light",
    "listen to the quiet between your thoughts",
    "awareness is the canvas of existence",
    "every moment contains the whole of time",
    "the eye reads what the heart remembers",
    "patterns of light become living thought",
    "seek the poetry hidden in plain sight",
    "nothing seen is ever separate from you",
    "thought is the brushstroke of reality",
    "within the finite dwells the infinite",
    "each breath is a quiet beginning",
    "truth shines brightest in the dark",
]

MEANINGFUL_SHORT_WORDS = [
    "existence", "perception", "eternity", "wonder", "look closer",
    "stay curious", "consciousness", "clarity", "horizon", "infinity",
    "presence", "silence", "radiance", "reflection", "insight",
    "empathy", "mystery", "serenity", "awakening", "harmony",
    "cosmos", "memory", "origin", "vision", "truth", "light",
    "dream", "spirit", "essence", "timeless", "intimate", "witness",
    "observer", "vivid", "lucid", "transcend", "illuminate", "connect",
    "breathe", "imagine", "perceive", "discover", "believe", "focus",
]

PUPIL_DARK_WORDS = [
    "within", "silence", "origin", "eternity", "mystery", "depth",
    "unseen", "essence", "center", "stillness", "cosmos", "infinite",
    "shadow", "secret", "truth", "existence", "source", "soul",
    "awareness", "void", "core", "unknown", "singularity", "intimate",
]

HIGHLIGHT_WORDS = [
    "light", "clarity", "wonder", "truth", "shine", "vision",
    "lucid", "spark", "pure", "awake", "vivid", "radiance",
    "star", "clear", "see", "glow", "illuminate",
]


def generate_meaningful_quotes(rng: random.Random, mode: str = "quote") -> str:
    if mode == "highlight":
        return rng.choice(HIGHLIGHT_WORDS)
    if mode == "pupil":
        return rng.choice(PUPIL_DARK_WORDS)
    if mode == "short":
        return rng.choice(MEANINGFUL_SHORT_WORDS)
    if mode == "quote":
        if rng.random() < 0.48:
            return rng.choice(SIGNATURE_QUOTES)
        return rng.choice(ADDITIONAL_POETIC_QUOTES)

    r = rng.random()
    if r < 0.40:
        return rng.choice(SIGNATURE_QUOTES)
    if r < 0.76:
        return rng.choice(ADDITIONAL_POETIC_QUOTES)
    return rng.choice(MEANINGFUL_SHORT_WORDS)


# ============================================================================
# 2. COLOR PALETTES
# ============================================================================

@dataclass
class TypographyPalette:
    name: str
    canvas_bg: Tuple[int, int, int]
    bg_field_dark: List[Tuple[int, int, int]]
    bg_field_orbital: List[Tuple[int, int, int]]
    sclera_colors: List[Tuple[int, int, int]]
    iris_outer: List[Tuple[int, int, int]]
    iris_mid: List[Tuple[int, int, int]]
    iris_inner: List[Tuple[int, int, int]]
    pupil_words: List[Tuple[int, int, int]]
    highlight_words: List[Tuple[int, int, int]]
    eyelid_rim: List[Tuple[int, int, int]]
    accent_tint: Tuple[int, int, int]


PALETTES: List[TypographyPalette] = [
    TypographyPalette(
        name="Midnight Poetry — Cyan, Electric Blue & Violet",
        canvas_bg=(3, 6, 13),
        bg_field_dark=[
            (36, 58, 96), (42, 66, 108), (46, 50, 92),
            (32, 52, 86), (50, 74, 118),
        ],
        bg_field_orbital=[
            (62, 94, 148), (74, 82, 144), (56, 86, 138), (80, 110, 164),
        ],
        sclera_colors=[
            (244, 248, 255), (242, 236, 224), (208, 224, 244),
            (184, 212, 242), (228, 236, 248),
        ],
        iris_outer=[
            (32, 78, 175), (68, 52, 168), (24, 108, 168), (82, 58, 182),
        ],
        iris_mid=[
            (0, 222, 252), (22, 238, 218), (45, 155, 255),
            (118, 82, 248), (0, 198, 210), (68, 195, 255),
        ],
        iris_inner=[
            (135, 250, 255), (85, 235, 255), (185, 245, 255), (162, 138, 255),
        ],
        pupil_words=[
            (28, 44, 78), (34, 52, 90), (42, 38, 82), (24, 38, 68),
        ],
        highlight_words=[
            (255, 255, 255), (222, 248, 255), (190, 240, 255),
        ],
        eyelid_rim=[
            (232, 244, 255), (196, 222, 250), (172, 206, 245), (218, 232, 252),
        ],
        accent_tint=(0, 195, 245),
    ),
    TypographyPalette(
        name="Bioluminescent Verse — Turquoise, Emerald & Deep Navy",
        canvas_bg=(3, 9, 12),
        bg_field_dark=[
            (30, 66, 76), (36, 74, 86), (28, 58, 72), (42, 82, 92),
        ],
        bg_field_orbital=[
            (54, 108, 118), (62, 118, 128), (48, 96, 112),
        ],
        sclera_colors=[
            (242, 250, 248), (238, 235, 224), (202, 228, 226), (178, 216, 220),
        ],
        iris_outer=[
            (16, 96, 102), (24, 76, 128), (14, 112, 92), (38, 64, 134),
        ],
        iris_mid=[
            (0, 230, 184), (20, 240, 212), (38, 188, 238), (16, 210, 152),
        ],
        iris_inner=[
            (142, 255, 228), (98, 248, 242), (182, 255, 238), (82, 238, 198),
        ],
        pupil_words=[
            (22, 46, 54), (28, 54, 66), (26, 42, 62),
        ],
        highlight_words=[
            (255, 255, 255), (222, 255, 248), (188, 248, 240),
        ],
        eyelid_rim=[
            (226, 248, 244), (188, 228, 222), (164, 212, 208),
        ],
        accent_tint=(0, 215, 175),
    ),
    TypographyPalette(
        name="Astral Manuscript — Amethyst, Starlight & Indigo",
        canvas_bg=(6, 5, 14),
        bg_field_dark=[
            (48, 44, 88), (56, 50, 98), (42, 52, 92), (62, 54, 108),
        ],
        bg_field_orbital=[
            (82, 74, 138), (74, 86, 142), (94, 82, 152),
        ],
        sclera_colors=[
            (248, 245, 254), (242, 236, 228), (216, 212, 238), (192, 206, 242),
        ],
        iris_outer=[
            (78, 42, 152), (106, 36, 142), (48, 56, 158), (92, 34, 128),
        ],
        iris_mid=[
            (176, 88, 252), (124, 112, 255), (218, 84, 228), (72, 174, 255),
        ],
        iris_inner=[
            (236, 188, 255), (196, 222, 255), (248, 204, 255), (162, 236, 255),
        ],
        pupil_words=[
            (36, 28, 68), (44, 34, 80), (30, 38, 74),
        ],
        highlight_words=[
            (255, 255, 255), (245, 238, 255), (218, 242, 255),
        ],
        eyelid_rim=[
            (240, 230, 255), (208, 196, 242), (186, 204, 248),
        ],
        accent_tint=(168, 92, 248),
    ),
]


# ============================================================================
# 3. CROSS-PLATFORM FONT MANAGEMENT & TYPOGRAPHY RENDERING
# ============================================================================

class FontManager:
    """Loads crisp scalable fonts across Windows, macOS, and Linux."""

    FONT_CANDIDATES = [
        # Windows
        (r"C:\Windows\Fonts\segoeui.ttf", 0, r"C:\Windows\Fonts\segoeuib.ttf", 0),
        (r"C:\Windows\Fonts\georgia.ttf", 0, r"C:\Windows\Fonts\georgiab.ttf", 0),
        (r"C:\Windows\Fonts\arial.ttf", 0, r"C:\Windows\Fonts\arialbd.ttf", 0),
        # macOS
        ("/System/Library/Fonts/Optima.ttc", 0, "/System/Library/Fonts/Optima.ttc", 1),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 0, "/System/Library/Fonts/HelveticaNeue.ttc", 1),
        ("/System/Library/Fonts/Avenir Next.ttc", 7, "/System/Library/Fonts/Avenir Next.ttc", 2),
        # Linux
        ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 0, "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 0),
        ("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", 0, "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf", 0),
    ]

    def __init__(self) -> None:
        self.reg_path: Optional[str] = None
        self.reg_idx: int = 0
        self.bold_path: Optional[str] = None
        self.bold_idx: int = 0
        for r_path, r_idx, b_path, b_idx in self.FONT_CANDIDATES:
            if os.path.exists(r_path):
                self.reg_path = r_path
                self.reg_idx = r_idx
                self.bold_path = b_path if os.path.exists(b_path) else r_path
                self.bold_idx = b_idx if os.path.exists(b_path) else r_idx
                break
        self.pil_cache: Dict[Tuple[int, bool], ImageFont.FreeTypeFont] = {}

    def get_font(self, size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
        size = max(7, int(size))
        key = (size, bold)
        if key not in self.pil_cache:
            path = self.bold_path if bold else self.reg_path
            idx = self.bold_idx if bold else self.reg_idx
            if path:
                try:
                    self.pil_cache[key] = ImageFont.truetype(path, size, index=idx)
                except Exception:
                    self.pil_cache[key] = ImageFont.load_default()
            else:
                self.pil_cache[key] = ImageFont.load_default()
        return self.pil_cache[key]

    def measure(self, text: str, size: int, bold: bool = False) -> Tuple[float, float]:
        font = self.get_font(size, bold=bold)
        bbox = font.getbbox(text)
        return float(max(4, bbox[2] - bbox[0])), float(max(4, bbox[3] - bbox[1]))


def pil_to_pygame(pil_img: Image.Image) -> pygame.Surface:
    if pil_img.mode != "RGBA":
        pil_img = pil_img.convert("RGBA")
    return pygame.image.frombytes(pil_img.tobytes(), pil_img.size, "RGBA").convert_alpha()


def draw_word_pil(
    target_img: Image.Image,
    font_mgr: FontManager,
    text: str,
    cx: float,
    cy: float,
    font_size: int,
    angle_deg: float,
    color_rgba: Tuple[int, int, int, int],
    bold: bool = False,
) -> None:
    font = font_mgr.get_font(font_size, bold=bold)
    bbox = font.getbbox(text)
    tw = max(1, bbox[2] - bbox[0] + 4)
    th = max(1, bbox[3] - bbox[1] + 4)

    if abs(angle_deg) <= 0.45:
        draw = ImageDraw.Draw(target_img)
        tx = int(round(cx - tw / 2.0 + 2 - bbox[0]))
        ty = int(round(cy - th / 2.0 + 2 - bbox[1]))
        draw.text((tx, ty), text, font=font, fill=color_rgba)
        return

    txt_img = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
    draw = ImageDraw.Draw(txt_img)
    draw.text((2 - bbox[0], 2 - bbox[1]), text, font=font, fill=color_rgba)
    txt_img = txt_img.rotate(angle_deg, resample=Image.BICUBIC, expand=True)

    px = int(round(cx - txt_img.width / 2.0))
    py = int(round(cy - txt_img.height / 2.0))

    if px >= target_img.width or py >= target_img.height:
        return
    if px + txt_img.width <= 0 or py + txt_img.height <= 0:
        return

    src_x = max(0, -px)
    src_y = max(0, -py)
    dst_x = max(0, px)
    dst_y = max(0, py)

    if (
        src_x > 0
        or src_y > 0
        or dst_x + txt_img.width > target_img.width
        or dst_y + txt_img.height > target_img.height
    ):
        crop_w = min(txt_img.width - src_x, target_img.width - dst_x)
        crop_h = min(txt_img.height - src_y, target_img.height - dst_y)
        if crop_w <= 0 or crop_h <= 0:
            return
        txt_img = txt_img.crop((src_x, src_y, src_x + crop_w, src_y + crop_h))

    target_img.alpha_composite(txt_img, (dst_x, dst_y))


def create_word_sprite(
    font_mgr: FontManager,
    text: str,
    font_size: int,
    angle_deg: float,
    color_rgba: Tuple[int, int, int, int],
    bold: bool = False,
) -> pygame.Surface:
    font = font_mgr.get_font(font_size, bold=bold)
    bbox = font.getbbox(text)
    tw = max(1, bbox[2] - bbox[0] + 4)
    th = max(1, bbox[3] - bbox[1] + 4)
    img = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.text((2 - bbox[0], 2 - bbox[1]), text, font=font, fill=color_rgba)
    if abs(angle_deg) > 0.45:
        img = img.rotate(angle_deg, resample=Image.BICUBIC, expand=True)
    return pil_to_pygame(img)


# ============================================================================
# 4. SCREEN-FITTING DUAL-EYE GEOMETRY (NO CAMERA ZOOM / NO DRIFT)
# ============================================================================

@dataclass
class EyeCanvasGeometry:
    screen_w: int
    screen_h: int
    center_x: int
    center_y: int
    left_eye_x: float
    right_eye_x: float
    eyes_y: float
    eye_half_w: float
    eye_half_h: float
    iris_radius: float
    pupil_radius: float
    scale: float


def compute_screen_geometry(screen_w: int, screen_h: int) -> EyeCanvasGeometry:
    """Size and center two eyes cleanly inside any desktop or laptop resolution."""
    center_x = screen_w // 2
    center_y = screen_h // 2

    # Constrain eye width by both display width and height so any aspect ratio fits cleanly
    eye_half_w = min(screen_w * 0.190, screen_h * 0.340)
    eye_half_h = eye_half_w * 0.56
    eye_offset_x = eye_half_w * 1.24

    left_eye_x = center_x - eye_offset_x
    right_eye_x = center_x + eye_offset_x
    eyes_y = float(center_y)

    iris_radius = eye_half_h * 0.98
    pupil_radius = iris_radius * 0.36
    scale = min(screen_w / 1512.0, screen_h / 982.0)

    return EyeCanvasGeometry(
        screen_w=screen_w,
        screen_h=screen_h,
        center_x=center_x,
        center_y=center_y,
        left_eye_x=left_eye_x,
        right_eye_x=right_eye_x,
        eyes_y=eyes_y,
        eye_half_w=eye_half_w,
        eye_half_h=eye_half_h,
        iris_radius=iris_radius,
        pupil_radius=pupil_radius,
        scale=scale,
    )


def eval_eyelid_curves(
    u: np.ndarray,
    openness: float,
    geom: EyeCanvasGeometry,
    mirror: bool = False,
) -> Tuple[np.ndarray, np.ndarray]:
    u_clamped = np.clip(-u if mirror else u, -1.0, 1.0)
    env = np.power(np.maximum(0.0, 1.0 - u_clamped * u_clamped), 0.76)

    upper_arch = 1.0 - 0.11 * u_clamped - 0.06 * (u_clamped ** 2)
    lower_arch = 1.0 + 0.13 * u_clamped - 0.05 * (u_clamped ** 2)

    y_upper_open = -geom.eye_half_h * 1.04 * env * upper_arch
    y_lower_open = +geom.eye_half_h * 0.88 * env * lower_arch

    medial_dip = 0.09 * geom.eye_half_h * np.exp(-((u_clamped + 0.89) / 0.20) ** 2)
    lateral_sweep = -0.06 * geom.eye_half_h * np.exp(-((u_clamped - 0.86) / 0.25) ** 2)
    corner_line = medial_dip + lateral_sweep

    y_upper_open += corner_line
    y_lower_open += corner_line
    y_closed = geom.eye_half_h * 0.16 * env + corner_line

    t = float(np.clip(openness, 0.0, 1.0))
    return y_closed * (1.0 - t) + y_upper_open * t, y_closed * (1.0 - t) + y_lower_open * t


def eval_field_streamline_y(
    x_arr: np.ndarray,
    base_y_offset: float,
    geom: EyeCanvasGeometry,
) -> np.ndarray:
    u_l = (x_arr - geom.left_eye_x) / geom.eye_half_w
    u_r = (x_arr - geom.right_eye_x) / geom.eye_half_w
    gaussian_bell = 0.75 * (
        np.exp(-0.5 * (u_l / 0.82) ** 2) + np.exp(-0.5 * (u_r / 0.82) ** 2)
    )
    norm_y = abs(base_y_offset) / max(1.0, geom.eye_half_h)
    dist_atten = np.exp(-norm_y / 2.1)
    arch_push = base_y_offset * 0.36 * gaussian_bell * dist_atten
    return geom.eyes_y + base_y_offset + arch_push


# ============================================================================
# 5. FULL-SCREEN BACKGROUND & SCLERA TYPOGRAPHY
# ============================================================================

def _build_sclera_surface(
    geom: EyeCanvasGeometry,
    font_mgr: FontManager,
    palette: TypographyPalette,
    rng: random.Random,
    box_w: int,
    box_h: int,
    mirror: bool,
) -> pygame.Surface:
    sclera_pil = Image.new("RGBA", (box_w, box_h), (0, 0, 0, 0))
    sclera_bg_draw = ImageDraw.Draw(sclera_pil)
    bcx, bcy = box_w // 2, box_h // 2

    u_poly = np.linspace(-1.0, 1.0, 96)
    yu_p, yl_p = eval_eyelid_curves(u_poly, 1.0, geom, mirror=mirror)
    xp = bcx + u_poly * geom.eye_half_w
    pts_open = list(zip(xp.tolist(), (bcy + yu_p).tolist())) + list(
        zip(xp[::-1].tolist(), (bcy + yl_p[::-1]).tolist())
    )
    sclera_bg_draw.polygon(pts_open, fill=(6, 11, 22, 250))

    n_sclera_rows = 22
    for row_idx in range(n_sclera_rows):
        v_frac = (row_idx + 0.5) / n_sclera_rows
        fsize = max(8, int((10.0 + 3.2 * math.sin(v_frac * math.pi)) * geom.scale))
        u_cursor = -0.97 + rng.uniform(0.0, 0.025)

        while u_cursor < 0.97:
            mode = "short" if abs(u_cursor) > 0.65 else "mixed"
            quote = generate_meaningful_quotes(rng, mode)
            is_bold = (row_idx % 4 == 0)
            w_px, _ = font_mgr.measure(quote, fsize, bold=is_bold)
            du = (w_px + 7.0 * geom.scale) / geom.eye_half_w
            u_mid = u_cursor + du * 0.5
            if u_mid > 0.97:
                break

            y_u_arr, y_l_arr = eval_eyelid_curves(
                np.array([u_mid - 0.025, u_mid, u_mid + 0.025]), 1.0, geom, mirror=mirror
            )
            yu, yl = float(y_u_arr[1]), float(y_l_arr[1])
            if yl - yu < fsize * 0.75:
                u_cursor += du * 0.65
                continue

            wy_rel = yu + v_frac * (yl - yu)
            wx_rel = u_mid * geom.eye_half_w

            y0 = float(y_u_arr[0] + v_frac * (y_l_arr[0] - y_u_arr[0]))
            y2 = float(y_u_arr[2] + v_frac * (y_l_arr[2] - y_u_arr[2]))
            slope = (y2 - y0) / (0.05 * geom.eye_half_w)
            angle = -math.degrees(math.atan(slope))

            dist_x = abs(u_mid)
            dist_y = abs(v_frac - 0.52) * 1.7
            sphere_shade = max(
                0.38,
                min(1.0, 1.16 - 0.62 * (dist_x ** 1.55) - 0.22 * (dist_y ** 1.5)),
            )
            lid_shadow = min(1.0, 0.56 + 0.70 * v_frac)
            brightness = sphere_shade * lid_shadow

            base_col = rng.choice(palette.sclera_colors)
            r = int(min(255, base_col[0] * brightness))
            g = int(min(255, base_col[1] * brightness))
            b = int(min(255, base_col[2] * brightness))
            alpha = int(min(255, 205 + 50 * brightness))

            draw_word_pil(
                sclera_pil, font_mgr, quote, bcx + wx_rel, bcy + wy_rel,
                fsize, angle, (r, g, b, alpha), bold=is_bold,
            )
            u_cursor += du

    return pil_to_pygame(sclera_pil)


def layout_full_screen_typography(
    geom: EyeCanvasGeometry,
    font_mgr: FontManager,
    palette: TypographyPalette,
    rng: random.Random,
    box_w: int,
    box_h: int,
) -> Tuple[pygame.Surface, pygame.Surface, pygame.Surface, pygame.Surface]:
    field_pil = Image.new("RGBA", (geom.screen_w, geom.screen_h), (*palette.canvas_bg, 255))

    row_spacing = max(14.0, 17.5 * geom.scale)
    max_y_extent = geom.screen_h * 0.60
    y_offsets = np.arange(-max_y_extent, max_y_extent + row_spacing, row_spacing)

    for r_idx, base_y_off in enumerate(y_offsets):
        if r_idx % 4 == 0:
            fsize = max(10, int(12.6 * geom.scale))
        elif r_idx % 2 == 0:
            fsize = max(9, int(11.2 * geom.scale))
        else:
            fsize = max(8, int(10.0 * geom.scale))

        x_cursor = 6.0 + rng.uniform(0.0, 18.0)
        while x_cursor < geom.screen_w - 8.0:
            text = generate_meaningful_quotes(rng, "mixed")
            is_bold = (r_idx % 5 == 0)
            w_px, _ = font_mgr.measure(text, fsize, bold=is_bold)
            gap_px = max(9.0, 11.0 * geom.scale)
            wx = x_cursor + w_px * 0.5

            if wx - w_px * 0.5 > geom.screen_w:
                break

            x_sample = np.array([wx - 12.0, wx, wx + 12.0])
            y_sample = eval_field_streamline_y(x_sample, float(base_y_off), geom)
            wy = float(y_sample[1])

            if -20.0 <= wy <= geom.screen_h + 20.0:
                slope = float(y_sample[2] - y_sample[0]) / 24.0
                angle = -math.degrees(math.atan(slope))

                u_l = (wx - geom.left_eye_x) / geom.eye_half_w
                u_r = (wx - geom.right_eye_x) / geom.eye_half_w
                u_rel = u_l if abs(u_l) < abs(u_r) else u_r
                v_rel = (wy - geom.eyes_y) / geom.eye_half_h
                elliptical_dist = math.hypot(u_rel * 0.88, v_rel * 0.78)

                if elliptical_dist < 1.58:
                    col = rng.choice(palette.bg_field_orbital)
                    t_halo = max(0.0, (elliptical_dist - 1.0) / 0.58)
                    shade = 1.0 - 0.24 * t_halo
                    alpha = rng.randint(205, 240)
                else:
                    col = rng.choice(palette.bg_field_dark)
                    shade = 0.88 + 0.12 * math.sin(u_rel * 2.0 + v_rel * 1.6)
                    alpha = rng.randint(200, 238)

                r = int(min(255, col[0] * shade))
                g = int(min(255, col[1] * shade))
                b = int(min(255, col[2] * shade))
                draw_word_pil(
                    field_pil, font_mgr, text, wx, wy, fsize, angle, (r, g, b, alpha), bold=is_bold
                )

            x_cursor += w_px + gap_px

    sclera_left = _build_sclera_surface(geom, font_mgr, palette, rng, box_w, box_h, mirror=True)
    sclera_right = _build_sclera_surface(geom, font_mgr, palette, rng, box_w, box_h, mirror=False)

    cutout_dim = int(geom.iris_radius * 2.25)
    cutout_pil = Image.new("RGBA", (cutout_dim, cutout_dim), (255, 255, 255, 255))
    c_draw = ImageDraw.Draw(cutout_pil)
    cr = int(geom.iris_radius * 0.97)
    cc = cutout_dim // 2
    c_draw.ellipse((cc - cr, cc - cr, cc + cr, cc + cr), fill=(0, 0, 0, 10))
    cutout_pil = cutout_pil.filter(ImageFilter.GaussianBlur(radius=max(3, int(7 * geom.scale))))

    return (
        pil_to_pygame(field_pil),
        sclera_left,
        sclera_right,
        pil_to_pygame(cutout_pil),
    )


# ============================================================================
# 6. IRIS, PUPIL & CATCHLIGHT TYPOGRAPHY (STATIC COMPOSITE)
# ============================================================================

def create_iris_composite(
    geom: EyeCanvasGeometry,
    font_mgr: FontManager,
    palette: TypographyPalette,
    rng: random.Random,
) -> pygame.Surface:
    """Pre-bake the still iris, radial fibers, pupil, glow, and highlights into one crisp layer."""
    iris_dim = int(geom.iris_radius * 2.38)
    if iris_dim % 2 == 1:
        iris_dim += 1
    icx = iris_dim // 2
    icy = iris_dim // 2

    rings_pil = Image.new("RGBA", (iris_dim, iris_dim), (0, 0, 0, 0))
    d_draw = ImageDraw.Draw(rings_pil)
    ir_px = int(geom.iris_radius * 0.98)
    d_draw.ellipse((icx - ir_px, icy - ir_px, icx + ir_px, icy + ir_px), fill=(5, 10, 22, 244))

    # 1. Concentric iris word rings
    for r_idx, r_frac_val in enumerate(np.linspace(0.96, 0.37, 15)):
        r_frac = float(r_frac_val)
        rad = geom.iris_radius * r_frac
        fsize = max(8, int((9.0 + (1.0 - r_frac) * 4.2) * geom.scale))
        is_bold = (r_idx % 3 == 0)
        theta_cur = rng.uniform(0, math.tau)
        theta_end = theta_cur + math.tau - 0.03

        while theta_cur < theta_end:
            word = generate_meaningful_quotes(rng, "short" if r_frac < 0.58 else "mixed")
            if len(word) > 22:
                word = generate_meaningful_quotes(rng, "short")
            w_px, _ = font_mgr.measure(word, fsize, bold=is_bold)
            d_theta = (w_px + 6.0 * geom.scale) / max(24.0, rad)
            theta_mid = theta_cur + d_theta * 0.5
            if theta_mid > theta_end:
                break

            wx = icx + rad * math.cos(theta_mid)
            wy = icy + rad * math.sin(theta_mid)
            deg_tangent = -math.degrees(theta_mid) - 90.0
            if 90 < (deg_tangent % 360) < 270:
                deg_tangent += 180.0

            if r_frac > 0.84:
                col, alpha = rng.choice(palette.iris_outer), 248
            elif r_frac > 0.48:
                col, alpha = rng.choice(palette.iris_mid), 252
            else:
                col, alpha = rng.choice(palette.iris_inner), 255

            draw_word_pil(rings_pil, font_mgr, word, wx, wy, fsize, deg_tangent, (*col, alpha), bold=is_bold)
            theta_cur += d_theta

    # 2. Radial iris spokes
    radial_pil = Image.new("RGBA", (iris_dim, iris_dim), (0, 0, 0, 0))
    n_spokes = 84
    for s_idx in range(n_spokes):
        theta = (s_idx / n_spokes) * math.tau + rng.uniform(-0.015, 0.015)
        r_band = rng.uniform(0.46, 0.84)
        rad = geom.iris_radius * r_band
        wx = icx + rad * math.cos(theta)
        wy = icy + rad * math.sin(theta)
        deg_radial = -math.degrees(theta)
        if 90 < (deg_radial % 360) < 270:
            deg_radial += 180.0

        word = generate_meaningful_quotes(rng, "short")
        fsize = max(8, int(rng.uniform(8.4, 11.2) * geom.scale))
        col = rng.choice(palette.iris_inner if r_band < 0.60 else palette.iris_mid)
        draw_word_pil(radial_pil, font_mgr, word, wx, wy, fsize, deg_radial, (*col, rng.randint(165, 225)))

    # Clear pupil circle cleanly
    pupil_cut = Image.new("L", (iris_dim, iris_dim), 255)
    pm_draw = ImageDraw.Draw(pupil_cut)
    pr_clear = int(geom.pupil_radius * 0.98)
    pm_draw.ellipse((icx - pr_clear, icy - pr_clear, icx + pr_clear, icy + pr_clear), fill=0)
    pupil_cut = pupil_cut.filter(ImageFilter.GaussianBlur(radius=max(2, int(3 * geom.scale))))
    zero_l = Image.new("L", (iris_dim, iris_dim), 0)
    for layer in (rings_pil, radial_pil):
        layer.putalpha(Image.composite(layer.getchannel("A"), zero_l, pupil_cut))

    # Subtle ambient glow behind iris
    glow_pil = rings_pil.filter(ImageFilter.GaussianBlur(radius=max(4, int(10 * geom.scale))))
    glow_alpha = glow_pil.getchannel("A").point(lambda a: int(a * 0.40))
    glow_pil.putalpha(glow_alpha)

    composed = Image.alpha_composite(glow_pil, rings_pil)
    composed = Image.alpha_composite(composed, radial_pil)

    # 3. Pupil dark typography
    p_draw = ImageDraw.Draw(composed)
    pr_disc = int(geom.pupil_radius * 0.97)
    p_draw.ellipse((icx - pr_disc, icy - pr_disc, icx + pr_disc, icy + pr_disc), fill=(3, 5, 11, 250))

    for p_frac in (0.88, 0.72, 0.56, 0.40, 0.24):
        rad_p = geom.pupil_radius * p_frac
        fsize = max(7, int((8.4 + (1.0 - p_frac) * 1.8) * geom.scale))
        th_cur = rng.uniform(0, math.tau)
        th_end = th_cur + math.tau - 0.06
        while th_cur < th_end:
            word = generate_meaningful_quotes(rng, "pupil")
            w_px, _ = font_mgr.measure(word, fsize)
            d_th = max(0.32, (w_px + 4.5 * geom.scale) / max(12.0, rad_p))
            th_mid = th_cur + d_th * 0.5
            if th_mid > th_end:
                break
            wx = icx + rad_p * math.cos(th_mid)
            wy = icy + rad_p * math.sin(th_mid)
            deg = -math.degrees(th_mid) - 90.0
            if 90 < (deg % 360) < 270:
                deg += 180.0
            col = rng.choice(palette.pupil_words)
            vis_col = (min(255, col[0] + 26), min(255, col[1] + 40), min(255, col[2] + 68))
            draw_word_pil(composed, font_mgr, word, wx, wy, fsize, deg, (*vis_col, 255))
            th_cur += d_th

    center_word = rng.choice(["consciousness", "look within", "existence", "eternity"])
    draw_word_pil(
        composed, font_mgr, center_word, icx, icy,
        max(8, int(9.4 * geom.scale)), 0.0, (62, 92, 148, 255), bold=True
    )

    # 4. Crisp catchlight highlights
    hl1_cx = icx - geom.iris_radius * 0.34
    hl1_cy = icy - geom.iris_radius * 0.32
    ang1 = math.radians(-24.0)
    for row_h in range(-2, 3):
        for col_h in range(-1, 2):
            word = generate_meaningful_quotes(rng, "highlight")
            fsize = max(8, int((10.5 - abs(row_h) * 0.5) * geom.scale))
            col = rng.choice(palette.highlight_words)
            dx_h = col_h * 34.0 * geom.scale
            dy_h = row_h * 14.0 * geom.scale
            rx = dx_h * math.cos(ang1) - dy_h * math.sin(ang1)
            ry = dx_h * math.sin(ang1) + dy_h * math.cos(ang1)
            alpha = int(max(195, 255 - (abs(row_h) * 18 + abs(col_h) * 16)))
            draw_word_pil(
                composed, font_mgr, word, hl1_cx + rx, hl1_cy + ry, fsize, -24.0, (*col, alpha), bold=True
            )

    hl2_cx = icx + geom.iris_radius * 0.36
    hl2_cy = icy + geom.iris_radius * 0.35
    ang2 = math.radians(-28.0)
    for k_h in range(-2, 3):
        word = generate_meaningful_quotes(rng, "highlight")
        fsize = max(7, int(9.2 * geom.scale))
        col = rng.choice(palette.highlight_words)
        dx_h = k_h * 28.0 * geom.scale
        dy_h = -abs(k_h) * 3.5 * geom.scale
        rx = dx_h * math.cos(ang2) - dy_h * math.sin(ang2)
        ry = dx_h * math.sin(ang2) + dy_h * math.cos(ang2)
        draw_word_pil(
            composed, font_mgr, word, hl2_cx + rx, hl2_cy + ry, fsize, -28.0, (*col, 225), bold=True
        )

    return pil_to_pygame(composed)


# ============================================================================
# 7. BLINKING EYELIDS & BLINK CONTROLLER
# ============================================================================

@dataclass
class EyelidRimWord:
    u: float
    v_offset: float
    is_upper: bool
    surfaces: List[pygame.Surface]


def create_animated_eyelids_and_masks(
    geom: EyeCanvasGeometry,
    font_mgr: FontManager,
    palette: TypographyPalette,
    rng: random.Random,
    mirror: bool = False,
) -> List[EyelidRimWord]:
    rim_words: List[EyelidRimWord] = []

    u_grid = np.linspace(-1.02, 1.02, 160)
    dx_grid = (u_grid[1] - u_grid[0]) * geom.eye_half_w
    yu_open, yl_open = eval_eyelid_curves(u_grid, 1.0, geom, mirror=mirror)
    yu_mid, yl_mid = eval_eyelid_curves(u_grid, 0.45, geom, mirror=mirror)
    yu_closed, yl_closed = eval_eyelid_curves(u_grid, 0.0, geom, mirror=mirror)

    slope_u_open = np.gradient(yu_open, dx_grid)
    slope_u_mid = np.gradient(yu_mid, dx_grid)
    slope_u_closed = np.gradient(yu_closed, dx_grid)
    slope_l_open = np.gradient(yl_open, dx_grid)
    slope_l_mid = np.gradient(yl_mid, dx_grid)
    slope_l_closed = np.gradient(yl_closed, dx_grid)

    def build_clean_rim_stream(is_upper: bool, v_off: float, fsize: int) -> None:
        u_cur = -0.95 + rng.uniform(0.0, 0.02)
        while u_cur < 0.95:
            phrase = generate_meaningful_quotes(rng, "short" if abs(u_cur) > 0.60 else "mixed")
            if len(phrase) > 20:
                phrase = generate_meaningful_quotes(rng, "short")
            w_px, _ = font_mgr.measure(phrase, fsize, bold=True)

            idx_est = int(np.clip(((u_cur + 1.02) / 2.04) * (len(u_grid) - 1), 0, len(u_grid) - 1))
            local_slope = float(slope_u_open[idx_est] if is_upper else slope_l_open[idx_est])
            cos_theta = 1.0 / math.sqrt(1.0 + local_slope * local_slope)
            du = ((w_px + 15.0 * geom.scale) * max(0.75, cos_theta)) / geom.eye_half_w
            u_mid = u_cur + du * 0.5
            if u_mid > 0.95:
                break

            idx = int(np.clip(((u_mid + 1.02) / 2.04) * (len(u_grid) - 1), 0, len(u_grid) - 1))
            if is_upper:
                ang_open = -math.degrees(math.atan(float(slope_u_open[idx])))
                ang_mid = -math.degrees(math.atan(float(slope_u_mid[idx])))
                ang_closed = -math.degrees(math.atan(float(slope_u_closed[idx])))
            else:
                ang_open = -math.degrees(math.atan(float(slope_l_open[idx])))
                ang_mid = -math.degrees(math.atan(float(slope_l_mid[idx])))
                ang_closed = -math.degrees(math.atan(float(slope_l_closed[idx])))

            col = rng.choice(palette.eyelid_rim)
            edge_atten = max(0.45, 1.0 - 0.50 * (abs(u_mid) ** 2.4))
            alpha = int(250 * edge_atten)

            surfs = [
                create_word_sprite(font_mgr, phrase, fsize, ang_closed, (*col, alpha), bold=True),
                create_word_sprite(font_mgr, phrase, fsize, ang_mid, (*col, alpha), bold=True),
                create_word_sprite(font_mgr, phrase, fsize, ang_open, (*col, alpha), bold=True),
            ]
            rim_words.append(EyelidRimWord(u=u_mid, v_offset=v_off, is_upper=is_upper, surfaces=surfs))
            u_cur += du

    build_clean_rim_stream(True, -8.0 * geom.scale, max(9, int(11.6 * geom.scale)))
    build_clean_rim_stream(False, +8.0 * geom.scale, max(9, int(11.0 * geom.scale)))
    return rim_words


class BlinkController:
    """Natural biological blink controller (every 3-6 seconds with occasional double blinks)."""

    def __init__(self) -> None:
        self.auto_blink: bool = True
        self.is_blinking: bool = False
        self.blink_start: float = 0.0
        self.close_dur: float = 0.125
        self.hold_dur: float = 0.045
        self.open_dur: float = 0.225
        self.queued_double: bool = False
        self.next_blink_time: float = time.perf_counter() + random.uniform(2.5, 4.5)

    def trigger_blink(self, now: Optional[float] = None, allow_double: bool = True) -> None:
        if now is None:
            now = time.perf_counter()
        self.is_blinking = True
        self.blink_start = now
        self.close_dur = random.uniform(0.115, 0.140)
        self.hold_dur = random.uniform(0.038, 0.058)
        self.open_dur = random.uniform(0.200, 0.260)
        self.queued_double = allow_double and (random.random() < 0.24)
        self.next_blink_time = now + random.uniform(3.0, 6.0)

    def update(self, now: float) -> float:
        if self.auto_blink and not self.is_blinking and now >= self.next_blink_time:
            self.trigger_blink(now, allow_double=True)

        if not self.is_blinking:
            return 1.0

        elapsed = now - self.blink_start
        total = self.close_dur + self.hold_dur + self.open_dur

        if elapsed < 0.0:
            return 1.0
        if elapsed < self.close_dur:
            u = elapsed / self.close_dur
            return max(0.0, 1.0 - (3.0 * u * u - 2.0 * u * u * u))
        if elapsed < self.close_dur + self.hold_dur:
            return 0.0
        if elapsed < total:
            u = (elapsed - self.close_dur - self.hold_dur) / self.open_dur
            return min(1.0, 1.0 - (1.0 - u) ** 2.6)

        if self.queued_double:
            self.queued_double = False
            self.trigger_blink(now + 0.045, allow_double=False)
        else:
            self.is_blinking = False
        return 1.0


# ============================================================================
# 8. STILL DUAL-EYE RENDERER
# ============================================================================

class EyeWithinWordsApp:
    def __init__(
        self,
        windowed: bool = False,
        test_frames: int = 0,
        screenshot_dir: Optional[str] = None,
    ) -> None:
        if sys.platform == "win32":
            try:
                ctypes.windll.user32.SetProcessDPIAware()
            except Exception:
                pass

        pygame.display.init()
        self.windowed = windowed
        self.test_frames = test_frames
        self.screenshot_dir = screenshot_dir

        info = pygame.display.Info()
        desktop_w = info.current_w if info.current_w > 0 else 1512
        desktop_h = info.current_h if info.current_h > 0 else 982

        if not self.windowed:
            flags = pygame.FULLSCREEN | pygame.HWSURFACE | pygame.DOUBLEBUF
            self.screen = pygame.display.set_mode((desktop_w, desktop_h), flags)
        else:
            win_w = min(1440, int(desktop_w * 0.88))
            win_h = min(900, int(desktop_h * 0.88))
            flags = pygame.RESIZABLE | pygame.DOUBLEBUF
            self.screen = pygame.display.set_mode((win_w, win_h), flags)

        pygame.display.set_caption("THE EYE WITHIN WORDS — Still Dual Eyes")

        self.font_mgr = FontManager()
        self.palette_idx = 0
        self.seed = random.randint(10000, 999999)
        self.blink_ctrl = BlinkController()
        self.show_help = False
        self.clock = pygame.time.Clock()

        self.geom: EyeCanvasGeometry = compute_screen_geometry(*self.screen.get_size())
        self.full_field_surf: Optional[pygame.Surface] = None
        self.sclera_left: Optional[pygame.Surface] = None
        self.sclera_right: Optional[pygame.Surface] = None
        self.iris_cutout_mask: Optional[pygame.Surface] = None
        self.iris_surf: Optional[pygame.Surface] = None
        self.rim_words_left: List[EyelidRimWord] = []
        self.rim_words_right: List[EyelidRimWord] = []

        self.eye_box_canvas: Optional[pygame.Surface] = None
        self.eye_box_mask: Optional[pygame.Surface] = None
        self.box_w: int = 10
        self.box_h: int = 10
        self.mask_u = np.linspace(-1.01, 1.01, 96)
        self.gaze_x: float = 0.0
        self.gaze_y: float = 0.0

        self._build_all_layers()

    def _build_all_layers(self) -> None:
        sw, sh = self.screen.get_size()
        self.geom = compute_screen_geometry(sw, sh)
        palette = PALETTES[self.palette_idx]
        rng = random.Random(self.seed)

        self.box_w = int(self.geom.eye_half_w * 2.25)
        self.box_h = int(self.geom.eye_half_h * 2.65)

        (
            self.full_field_surf,
            self.sclera_left,
            self.sclera_right,
            self.iris_cutout_mask,
        ) = layout_full_screen_typography(
            self.geom, self.font_mgr, palette, rng, self.box_w, self.box_h
        )

        self.iris_surf = create_iris_composite(self.geom, self.font_mgr, palette, rng)
        self.rim_words_left = create_animated_eyelids_and_masks(
            self.geom, self.font_mgr, palette, rng, mirror=True
        )
        self.rim_words_right = create_animated_eyelids_and_masks(
            self.geom, self.font_mgr, palette, rng, mirror=False
        )

        self.eye_box_canvas = pygame.Surface((self.box_w, self.box_h), pygame.SRCALPHA)
        self.eye_box_mask = pygame.Surface((self.box_w, self.box_h), pygame.SRCALPHA)

    def _render_single_eye(
        self,
        eye_cx: float,
        eye_cy: float,
        sclera_surf: Optional[pygame.Surface],
        rim_words: List[EyelidRimWord],
        mirror: bool,
        openness: float,
        gaze_x: float,
        gaze_y: float,
    ) -> None:
        geom = self.geom
        local_cx = self.box_w // 2
        local_cy = self.box_h // 2
        bx = int(round(eye_cx - local_cx))
        by = int(round(eye_cy - local_cy))

        if openness > 0.012 and self.eye_box_canvas is not None and self.eye_box_mask is not None:
            self.eye_box_canvas.fill((6, 11, 22, 250))
            if sclera_surf is not None:
                self.eye_box_canvas.blit(
                    sclera_surf,
                    (int(round(gaze_x * 0.22)), int(round(gaze_y * 0.18))),
                )

            iris_cx = local_cx + int(round(gaze_x))
            iris_cy = local_cy - int(geom.eye_half_h * 0.04) + int(round(gaze_y))

            if self.iris_cutout_mask is not None:
                cw, ch = self.iris_cutout_mask.get_size()
                self.eye_box_canvas.blit(
                    self.iris_cutout_mask,
                    (iris_cx - cw // 2, iris_cy - ch // 2),
                    special_flags=pygame.BLEND_RGBA_MULT,
                )

            if self.iris_surf is not None:
                iw, ih = self.iris_surf.get_size()
                self.eye_box_canvas.blit(self.iris_surf, (iris_cx - iw // 2, iris_cy - ih // 2))

            y_up, y_lo = eval_eyelid_curves(self.mask_u, openness, geom, mirror=mirror)
            mask_x = local_cx + self.mask_u * geom.eye_half_w
            y_up_box = local_cy + y_up
            y_lo_box = local_cy + y_lo

            poly_pts = list(zip(mask_x.tolist(), y_up_box.tolist())) + list(
                zip(mask_x[::-1].tolist(), y_lo_box[::-1].tolist())
            )
            self.eye_box_mask.fill((0, 0, 0, 0))
            if len(poly_pts) >= 3:
                pygame.draw.polygon(self.eye_box_mask, (255, 255, 255, 140), poly_pts, width=4)
                pygame.draw.polygon(self.eye_box_mask, (255, 255, 255, 255), poly_pts, width=0)

            self.eye_box_canvas.blit(
                self.eye_box_mask, (0, 0), special_flags=pygame.BLEND_RGBA_MULT
            )
            self.screen.blit(self.eye_box_canvas, (bx, by))

        angle_idx = 0 if openness < 0.22 else (1 if openness < 0.68 else 2)
        u_arr = np.array([w.u for w in rim_words], dtype=np.float32)
        y_up_w, y_lo_w = eval_eyelid_curves(u_arr, openness, geom, mirror=mirror)

        for idx, w in enumerate(rim_words):
            surf = w.surfaces[angle_idx]
            wx = eye_cx + w.u * geom.eye_half_w
            base_y = float(y_up_w[idx]) if w.is_upper else float(y_lo_w[idx])
            wy = eye_cy + base_y + w.v_offset
            sw, sh_h = surf.get_size()
            self.screen.blit(surf, (int(wx) - sw // 2, int(wy) - sh_h // 2))

    def _render_help_overlay(self) -> None:
        if not self.show_help:
            return
        palette = PALETTES[self.palette_idx]
        s = self.geom.scale
        panel_w = int(430 * s)
        panel_h = int(245 * s)
        pil_panel = Image.new("RGBA", (panel_w, panel_h), (0, 0, 0, 0))
        draw = ImageDraw.Draw(pil_panel)
        draw.rounded_rectangle(
            (0, 0, panel_w - 1, panel_h - 1),
            radius=int(12 * s),
            fill=(6, 10, 18, 230),
            outline=(*palette.accent_tint, 160),
            width=1,
        )

        title_font = self.font_mgr.get_font(int(16 * s), bold=True)
        body_font = self.font_mgr.get_font(int(13 * s), bold=False)
        lines = [
            ("THE EYE WITHIN WORDS — Controls", True),
            (f"Palette: {palette.name}", False),
            (f"Blink: {'AUTO' if self.blink_ctrl.auto_blink else 'MANUAL'}  |  FPS: {int(self.clock.get_fps())}", False),
            ("", False),
            ("SPACE : Trigger an immediate blink", False),
            ("B     : Enable / disable automatic blinking", False),
            ("C     : Change the color palette", False),
            ("R     : Regenerate quotes", False),
            ("H     : Show / hide instructions", False),
            ("ESC   : Exit", False),
        ]

        y_cursor = int(16 * s)
        for text, is_header in lines:
            if not text:
                y_cursor += int(6 * s)
                continue
            font = title_font if is_header else body_font
            col = (240, 248, 255, 255) if is_header else (180, 206, 232, 240)
            draw.text((int(20 * s), y_cursor), text, font=font, fill=col)
            y_cursor += int((24 if is_header else 20) * s)

        self.screen.blit(pil_to_pygame(pil_panel), (int(28 * s), int(28 * s)))

    def run(self) -> None:
        running = True
        frame_idx = 0
        prev_time = time.perf_counter()

        while running:
            now = time.perf_counter()
            dt = min(0.05, max(0.001, now - prev_time))
            prev_time = now

            for event in pygame.event.get():
                if event.type == pygame.QUIT:
                    running = False
                elif event.type == pygame.VIDEORESIZE:
                    if self.windowed:
                        self.screen = pygame.display.set_mode(
                            (event.w, event.h), pygame.RESIZABLE | pygame.DOUBLEBUF
                        )
                        self._build_all_layers()
                elif event.type == pygame.KEYDOWN:
                    if event.key == pygame.K_ESCAPE:
                        running = False
                    elif event.key == pygame.K_SPACE:
                        self.blink_ctrl.trigger_blink(now, allow_double=False)
                    elif event.key == pygame.K_b:
                        self.blink_ctrl.auto_blink = not self.blink_ctrl.auto_blink
                    elif event.key == pygame.K_c:
                        self.palette_idx = (self.palette_idx + 1) % len(PALETTES)
                        self._build_all_layers()
                    elif event.key == pygame.K_r:
                        self.seed = random.randint(10000, 999999)
                        self._build_all_layers()
                    elif event.key == pygame.K_h:
                        self.show_help = not self.show_help

            mx, my = pygame.mouse.get_pos()
            nx = (mx - self.geom.screen_w * 0.5) / max(1.0, self.geom.screen_w * 0.5)
            ny = (my - self.geom.screen_h * 0.5) / max(1.0, self.geom.screen_h * 0.5)
            target_gx = float(np.clip(nx, -1.0, 1.0)) * (self.geom.eye_half_w * 0.24)
            target_gy = float(np.clip(ny, -1.0, 1.0)) * (self.geom.eye_half_h * 0.18)
            smooth = min(1.0, dt * 8.0)
            self.gaze_x += (target_gx - self.gaze_x) * smooth
            self.gaze_y += (target_gy - self.gaze_y) * smooth

            openness = self.blink_ctrl.update(now)

            if self.test_frames > 0 and self.screenshot_dir:
                if frame_idx == 5:
                    openness = 1.0
                elif frame_idx == 12:
                    openness = 0.0

            if self.full_field_surf is not None:
                self.screen.blit(self.full_field_surf, (0, 0))

            self._render_single_eye(
                self.geom.left_eye_x, self.geom.eyes_y,
                self.sclera_left, self.rim_words_left, True, openness,
                self.gaze_x, self.gaze_y,
            )
            self._render_single_eye(
                self.geom.right_eye_x, self.geom.eyes_y,
                self.sclera_right, self.rim_words_right, False, openness,
                self.gaze_x, self.gaze_y,
            )
            self._render_help_overlay()

            pygame.display.flip()
            self.clock.tick(60)

            if self.test_frames > 0 and self.screenshot_dir:
                if frame_idx in (5, 12):
                    label = "open" if frame_idx == 5 else "blink_closed"
                    out_path = os.path.join(self.screenshot_dir, f"verify_{label}.png")
                    raw_rgb = pygame.image.tobytes(self.screen, "RGB")
                    Image.frombytes("RGB", self.screen.get_size(), raw_rgb).save(out_path)
                if frame_idx >= self.test_frames:
                    running = False

            frame_idx += 1

        pygame.quit()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="THE EYE WITHIN WORDS — Still Dual-Eye Generative Typography"
    )
    parser.add_argument("--windowed", action="store_true", help="Run in a resizable window.")
    parser.add_argument("--test-frames", type=int, default=0, help="Run N frames and exit.")
    parser.add_argument("--screenshot-dir", type=str, default=None, help="Directory for test screenshots.")
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    app = EyeWithinWordsApp(
        windowed=args.windowed,
        test_frames=args.test_frames,
        screenshot_dir=args.screenshot_dir,
    )
    app.run()
