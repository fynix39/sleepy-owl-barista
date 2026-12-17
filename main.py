#!/usr/bin/env python3
"""Brewed to Perfection: a sleepy owl barista's first latte art.

Draws one 1024x1024 storybook picture with PIL only: a tiny drowsy owl in a
cafe apron, one eye half-shut, feathers ruffled, pouring steamed milk from a
little pitcher into a big ceramic mug -- revealing a hilariously crooked
latte heart, one lobe far bigger than the other and tilted well off true.

Everything is rendered at 3x and downscaled for clean anti-aliased edges.
The result is written to $MAKEFUN_OUTPUT_DIR/entry.png (default /output).
"""

import math
import os

from PIL import Image, ImageDraw, ImageFilter

SS = 3                      # supersampling factor
W = H = 1024                # final size
CW, CH = W * SS, H * SS     # canvas size


def X(v):
    return v * SS


def box(x0, y0, x1, y1):
    return [X(x0), X(y0), X(x1), X(y1)]


def pts(seq):
    return [(X(x), X(y)) for x, y in seq]


# ---------------------------------------------------------------- palette
WALL_TOP = (250, 231, 199)
WALL_BOT = (243, 205, 164)
WOOD = (166, 110, 70)
WOOD_D = (138, 86, 52)
OWL = (146, 94, 58)
OWL_D = (110, 66, 38)
OWL_DD = (82, 48, 28)
CREAM = (255, 243, 221)
FACE = (250, 230, 196)
APRON = (138, 168, 136)
APRON_D = (104, 138, 104)
TERRA = (201, 111, 74)
TERRA_D = (168, 84, 54)
LATTE = (178, 118, 62)
LATTE_D = (150, 94, 46)
FOAM = (255, 246, 226)
INK = (62, 38, 24)
STEEL = (176, 188, 198)
STEEL_D = (128, 142, 154)
BLUSH = (242, 160, 140)


# ---------------------------------------------------------------- helpers
def vgrad(size, top, bottom):
    """Vertical gradient image of the given size."""
    w, h = size
    strip = Image.new("RGB", (1, h))
    px = strip.load()
    for y in range(h):
        t = y / max(h - 1, 1)
        px[0, y] = tuple(round(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
    return strip.resize((w, h))


def bezier(p0, p1, p2, p3, n=40):
    out = []
    for i in range(n + 1):
        t = i / n
        u = 1 - t
        x = u**3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t**3 * p3[0]
        y = u**3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t**3 * p3[1]
        out.append((x, y))
    return out


def smooth_closed(points, samples=14):
    """Catmull-Rom spline through a closed loop of points."""
    out = []
    m = len(points)
    for i in range(m):
        p0 = points[(i - 1) % m]
        p1 = points[i]
        p2 = points[(i + 1) % m]
        p3 = points[(i + 2) % m]
        for j in range(samples):
            t = j / samples
            t2, t3 = t * t, t * t * t
            x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t
                       + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
                       + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3)
            y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t
                       + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
                       + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
            out.append((x, y))
    return out


def poly(d, points, fill=None, outline=None, width=1):
    d.polygon(pts(points), fill=fill)
    if outline:
        d.line(pts(points + [points[0]]), fill=outline, width=X(width), joint="curve")


def blob(d, points, fill=None, outline=None, width=1):
    poly(d, smooth_closed(points), fill=fill, outline=outline, width=width)


def ellipse(d, x0, y0, x1, y1, fill=None, outline=None, width=1):
    d.ellipse(box(x0, y0, x1, y1), fill=fill,
              outline=outline, width=X(width) if outline else 1)


def line(d, points, fill, width=3):
    d.line(pts(points), fill=fill, width=X(width), joint="curve")
    for x, y in (points[0], points[-1]):
        r = width / 2
        ellipse(d, x - r, y - r, x + r, y + r, fill=fill)


def soft_shadow(img, cx, cy, rx, ry, alpha=90, blur=18):
    pad = blur * 3
    layer = Image.new("RGBA", (int(X(2 * (rx + pad))), int(X(2 * (ry + pad)))),
                      (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.ellipse([X(pad), X(pad), X(2 * rx + pad), X(2 * ry + pad)],
              fill=(70, 40, 20, alpha))
    layer = layer.filter(ImageFilter.GaussianBlur(X(blur)))
    img.alpha_composite(layer, (int(X(cx - rx - pad)), int(X(cy - ry - pad))))


def glow(img, cx, cy, r, color, alpha=110):
    small = Image.new("RGBA", (96, 96), (0, 0, 0, 0))
    d = ImageDraw.Draw(small)
    d.ellipse([30, 30, 66, 66], fill=color + (alpha,))
    small = small.filter(ImageFilter.GaussianBlur(13))
    layer = small.resize((int(X(2 * r)), int(X(2 * r))), Image.BICUBIC)
    img.alpha_composite(layer, (int(X(cx - r)), int(X(cy - r))))


def rotate(points, cx, cy, deg):
    a = math.radians(deg)
    ca, sa = math.cos(a), math.sin(a)
    return [(cx + (x - cx) * ca - (y - cy) * sa,
             cy + (x - cx) * sa + (y - cy) * ca) for x, y in points]


# ---------------------------------------------------------------- background
def draw_background(img):
    img.paste(vgrad((CW, CH), WALL_TOP, WALL_BOT), (0, 0))
    d = ImageDraw.Draw(img, "RGBA")

    # arched morning window, upper left
    wx0, wy0, wx1, wy1 = 52, 58, 330, 470
    sky = vgrad((int(X(wx1 - wx0)), int(X(wy1 - wy0))),
                (255, 214, 160), (255, 240, 205)).convert("RGBA")
    mask = Image.new("L", sky.size, 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle([0, 0, sky.size[0], sky.size[1]],
                         radius=int(X(120)), fill=255)
    md.rectangle([0, int(X(120)), sky.size[0], sky.size[1]], fill=255)
    img.paste(sky, (int(X(wx0)), int(X(wy0))), mask)
    d = ImageDraw.Draw(img, "RGBA")
    # rising sun + soft hills inside the window
    glow(img, 150, 330, 95, (255, 196, 110), 150)
    d = ImageDraw.Draw(img, "RGBA")
    ellipse(d, 104, 284, 196, 376, fill=(255, 205, 120, 255))
    blob(d, [(52, 470), (52, 402), (140, 368), (235, 398), (330, 380), (330, 470)],
         fill=(214, 158, 112, 255))
    blob(d, [(52, 470), (52, 432), (160, 404), (262, 430), (330, 420), (330, 470)],
         fill=(188, 128, 88, 255))
    # window frame + mullions
    d.rounded_rectangle(box(wx0, wy0, wx1, wy1), radius=X(120),
                        outline=(146, 96, 60, 255), width=X(13))
    d.rectangle(box(wx0 - 6, 452, wx1 + 6, 486), fill=(146, 96, 60, 255))
    line(d, [(191, 66), (191, 470)], (146, 96, 60, 255), 9)
    line(d, [(56, 268), (326, 268)], (146, 96, 60, 255), 9)
    # little plant on the sill
    blob(d, [(262, 452), (300, 452), (292, 414), (270, 414)], fill=TERRA + (255,))
    for ang, ln in ((-50, 46), (-22, 58), (4, 62), (30, 52), (55, 40)):
        a = math.radians(ang - 90)
        tip = (281 + ln * math.cos(a), 416 + ln * math.sin(a))
        line(d, [(281, 416), ((281 + tip[0]) / 2, (416 + tip[1]) / 2 - 6), tip],
             (104, 150, 96, 255), 7)

    # blurred menu board, upper right (chalk smudges, no readable text)
    board = Image.new("RGBA", img.size, (0, 0, 0, 0))
    bd = ImageDraw.Draw(board)
    bd.rounded_rectangle(box(742, 84, 972, 330), radius=X(16),
                         fill=(74, 66, 60, 255))
    bd.rounded_rectangle(box(742, 84, 972, 330), radius=X(16),
                         outline=(150, 104, 66, 255), width=X(10))
    for i, (yy, ln) in enumerate([(140, 150), (182, 118), (224, 158),
                                  (266, 96), (300, 132)]):
        bd.rounded_rectangle(box(776, yy, 776 + ln, yy + 13), radius=X(6),
                             fill=(245, 238, 220, 88))
        bd.ellipse(box(948, yy - 2, 962, yy + 12), fill=(245, 238, 220, 140))
    bd.ellipse(box(820, 102, 850, 126), fill=(245, 220, 180, 190))
    board = board.filter(ImageFilter.GaussianBlur(X(4.6)))
    img.alpha_composite(board)
    d = ImageDraw.Draw(img, "RGBA")

    # pendant lamps with warm glow
    for cx, cy in ((520, 128), (700, 96)):
        glow(img, cx, cy + 26, 120, (255, 205, 130), 95)
    d = ImageDraw.Draw(img, "RGBA")
    for cx, cy in ((520, 128), (700, 96)):
        line(d, [(cx, 0), (cx, cy - 34)], (110, 78, 52, 255), 6)
        blob(d, [(cx - 52, cy + 22), (cx - 30, cy - 34), (cx + 30, cy - 34),
                 (cx + 52, cy + 22)], fill=(168, 84, 54, 255))
        ellipse(d, cx - 17, cy + 8, cx + 17, cy + 42, fill=(255, 224, 160, 255))


    # wooden counter
    counter = vgrad((CW, int(X(1024 - 806))), WOOD, WOOD_D).convert("RGBA")
    img.paste(counter, (0, int(X(806))))
    d = ImageDraw.Draw(img, "RGBA")
    d.rectangle(box(0, 806, 1024, 824), fill=(188, 132, 86, 255))
    for yy in (872, 938):
        line(d, [(0, yy), (1024, yy)], (120, 74, 44, 120), 4)
    for xx in (180, 470, 760):
        line(d, [(xx, 830), (xx - 26, 1024)], (120, 74, 44, 90), 4)


# ---------------------------------------------------------------- the owl
def draw_owl(img):
    d = ImageDraw.Draw(img, "RGBA")

    # tail feathers peeking behind, left
    for i, ang in enumerate((-38, -14, 12)):
        a = math.radians(ang + 90)
        base = (238, 716)
        tip = (base[0] + 88 * math.cos(a) - 44, base[1] + 88 * math.sin(a))
        blob(d, [base, (tip[0] - 20, tip[1] - 26), tip, (tip[0] + 26, tip[1] + 4)],
             fill=OWL_D + (255,))

    # body: one round sleepy loaf, leaning a touch toward the mug
    body = [(452, 196), (590, 232), (664, 360), (668, 540), (612, 712),
            (492, 792), (352, 792), (238, 706), (196, 536), (212, 362),
            (292, 238)]
    blob(d, body, fill=OWL + (255,))
    # warm rim light on the window side
    rim = [(292, 238), (212, 362), (196, 536), (238, 706), (300, 770),
           (262, 560), (268, 380), (330, 262)]
    blob(d, rim, fill=(196, 138, 92, 110))
    # shaded far side
    shade = [(590, 232), (664, 360), (668, 540), (612, 712), (540, 782),
             (586, 540), (580, 340)]
    blob(d, shade, fill=(96, 56, 32, 90))
    d = ImageDraw.Draw(img, "RGBA")

    # ruffled ear tufts: left one flopped over, right one sticking up wonky
    blob(d, [(306, 258), (252, 206), (222, 224), (258, 246), (234, 268),
             (282, 294)], fill=OWL_D + (255,))
    blob(d, [(306, 258), (268, 222), (246, 236), (276, 256), (258, 274),
             (292, 292)], fill=OWL + (255,))
    blob(d, [(560, 252), (588, 176), (612, 208), (594, 232), (624, 244),
             (588, 284)], fill=OWL_D + (255,))
    blob(d, [(566, 254), (590, 202), (604, 224), (586, 242), (606, 254),
             (584, 278)], fill=OWL + (255,))
    # one stray feather standing straight up, bent at the tip
    line(d, [(440, 204), (436, 156), (454, 130)], OWL_D + (255,), 11)
    blob(d, [(454, 130), (484, 114), (476, 146), (450, 150)], fill=OWL + (255,))

    # cream facial disc (two soft lobes)
    blob(d, [(452, 252), (560, 282), (596, 392), (548, 500), (452, 540),
             (356, 500), (308, 392), (344, 282)], fill=FACE + (255,))
    blob(d, [(452, 252), (540, 292), (566, 392), (524, 482), (452, 514),
             (380, 482), (338, 392), (364, 292)], fill=(255, 240, 210, 255))
    # faint scalloped feather arcs on the disc edge
    for cx, cy in ((348, 330), (340, 420), (556, 330), (564, 420)):
        d.arc(box(cx - 34, cy - 26, cx + 34, cy + 26), start=20, end=160,
              fill=(214, 178, 132, 160), width=X(5))

    # droopy brow ridges
    line(d, bezier((330, 352), (368, 322), (414, 322), (438, 348)), OWL_D + (255,), 15)
    line(d, bezier((472, 346), (502, 320), (548, 322), (576, 350)), OWL_D + (255,), 15)

    # LEFT eye: half-shut, heavy lid sliding down, lashes, sleepy crescent
    ellipse(d, 336, 356, 436, 456, fill=(255, 252, 244, 255))
    ellipse(d, 352, 372, 420, 452, fill=INK + (255,))
    ellipse(d, 366, 382, 390, 406, fill=(255, 255, 255, 235))
    # the lid covers the top two-thirds
    blob(d, [(330, 402), (336, 348), (386, 330), (434, 352), (440, 402),
             (398, 424), (356, 420)], fill=(214, 164, 116, 255))
    line(d, bezier((332, 404), (380, 430), (416, 428), (440, 400)), INK + (255,), 9)
    for x0, y0, x1, y1 in ((352, 418, 340, 438), (386, 428, 380, 450),
                           (418, 420, 424, 440)):
        line(d, [(x0, y0), (x1, y1)], INK + (255,), 7)

    # RIGHT eye: wide open, straining to focus down on the mug
    ellipse(d, 478, 348, 584, 462, fill=(255, 252, 244, 255))
    ellipse(d, 492, 362, 570, 458, fill=INK + (255,))
    ellipse(d, 512, 392, 544, 424, fill=(88, 52, 30, 255))   # iris warmth
    ellipse(d, 524, 404, 540, 420, fill=INK + (255,))
    ellipse(d, 502, 374, 530, 402, fill=(255, 255, 255, 245))
    ellipse(d, 546, 428, 560, 442, fill=(255, 255, 255, 200))
    # a sliver of lid, even the good eye is tired
    blob(d, [(474, 372), (492, 340), (540, 334), (582, 358), (588, 380),
             (532, 366), (492, 368)], fill=(214, 164, 116, 255))
    line(d, bezier((476, 374), (528, 360), (566, 364), (588, 382)), INK + (255,), 8)
    # under-eye tired arcs
    d.arc(box(492, 440, 572, 492), start=25, end=155,
          fill=(196, 152, 108, 200), width=X(6))
    d.arc(box(350, 438, 424, 486), start=25, end=155,
          fill=(196, 152, 108, 200), width=X(6))

    # tiny beak, slightly open with effort
    blob(d, [(428, 452), (478, 452), (466, 488), (452, 500), (440, 488)],
         fill=(232, 150, 66, 255))
    blob(d, [(440, 486), (466, 486), (452, 506)], fill=(196, 104, 52, 255))

    # blush
    for cx in (330, 578):
        glow(img, cx, 478, 34, BLUSH, 120)
    d = ImageDraw.Draw(img, "RGBA")

    # floating sleepy Zzz, drawn as strokes, shrinking as they drift up
    for cx, cy, s, a in ((222, 322, 27, 235), (178, 258, 20, 190),
                         (146, 208, 14, 140)):
        line(d, [(cx - s, cy - s), (cx + s, cy - s), (cx - s, cy + s),
                 (cx + s, cy + s)], (110, 84, 120, a), max(5, s // 4))

    # ---------------------------------------------------------- apron
    # neck strap
    line(d, bezier((372, 574), (376, 532), (390, 512), (406, 504)),
         APRON_D + (255,), 13)
    line(d, bezier((536, 574), (532, 532), (518, 512), (502, 504)),
         APRON_D + (255,), 13)
    # bib + skirt of the apron
    apron = [(366, 566), (452, 596), (542, 566), (588, 668), (600, 806),
             (316, 806), (328, 668)]
    blob(d, apron, fill=APRON + (255,))
    blob(d, [(366, 566), (452, 596), (542, 566), (562, 632), (346, 632)],
         fill=(156, 184, 152, 255))
    # soft vertical folds
    for x0 in (360, 552):
        line(d, bezier((x0, 690), (x0 - 6, 744), (x0 + 2, 776), (x0 - 2, 802)),
             APRON_D + (100,), 8)
    # waistband + bow tied at the side
    d.rounded_rectangle(box(330, 650, 586, 678), radius=X(14),
                        fill=APRON_D + (255,))
    blob(d, [(588, 664), (652, 622), (664, 664), (640, 700), (594, 688)],
         fill=APRON_D + (255,))
    blob(d, [(588, 664), (646, 706), (618, 738), (586, 700)],
         fill=(92, 122, 92, 255))
    ellipse(d, 576, 648, 606, 682, fill=(92, 122, 92, 255))
    # pocket with a tiny crooked heart patch (foreshadowing)
    d.rounded_rectangle(box(398, 706, 516, 792), radius=X(14),
                        fill=(156, 184, 152, 255), outline=APRON_D + (255,),
                        width=X(6))
    line(d, [(398, 730), (516, 730)], APRON_D + (255,), 6)
    patch = heart_points(458, 762, 26, crooked=0.55, tilt=18, squash=1.0)
    poly(d, patch, fill=TERRA + (255,))

    # left wing resting on the counter, feathers splayed sleepily
    blob(d, [(268, 580), (206, 668), (196, 772), (252, 812), (322, 780),
             (330, 664)], fill=(128, 80, 48, 255))
    for i in range(3):
        line(d, bezier((238 + i * 30, 700), (232 + i * 30, 748),
                       (240 + i * 30, 782), (254 + i * 30, 800)),
             OWL_DD + (160,), 6)
    # (feet hidden behind the counter)


def heart_points(cx, cy, size, crooked=0.0, tilt=0.0, squash=1.0):
    """Parametric heart; crooked>0 inflates the left lobe, shrinks the right."""
    raw = []
    for i in range(160):
        t = 2 * math.pi * i / 160
        x = 16 * math.sin(t) ** 3
        y = (13 * math.cos(t) - 5 * math.cos(2 * t)
             - 2 * math.cos(3 * t) - math.cos(4 * t))
        if x < 0:
            x *= 1.0 + crooked          # big sleepy lobe
            y *= 1.0 + crooked * 0.35
        else:
            x *= 1.0 - crooked * 0.72   # the lobe that gave up
            y *= 1.0 - crooked * 0.30
        raw.append((cx + x * size / 16.0, cy - y * size / 16.0 * squash))
    if tilt:
        raw = rotate(raw, cx, cy, tilt)
    return raw


# ---------------------------------------------------------------- mug + pour
def draw_mug_and_pour(img):
    # saucer + shadow first
    soft_shadow(img, 726, 952, 300, 44, 110, 16)
    d = ImageDraw.Draw(img, "RGBA")
    ellipse(d, 452, 916, 1000, 992, fill=(250, 236, 212, 255))
    ellipse(d, 512, 928, 940, 980, fill=(232, 208, 176, 255))

    # mug body: big terracotta ceramic, foreground right
    mug = [(500, 668), (952, 668), (934, 856), (866, 934), (588, 934),
           (518, 856)]
    blob(d, mug, fill=TERRA + (255,))
    blob(d, [(500, 668), (600, 668), (592, 934), (588, 934), (518, 856)],
         fill=(224, 142, 98, 120))                       # lit side
    blob(d, [(850, 668), (952, 668), (934, 856), (866, 934), (812, 934),
             (838, 800)], fill=(150, 72, 44, 110))       # shaded side
    # slim cream stripe + a small sleepy crescent-and-star motif
    poly(d, [(518, 852), (934, 852), (924, 894), (528, 894)],
         fill=(250, 236, 212, 255))
    ellipse(d, 684, 730, 780, 826, fill=(250, 226, 178, 255))
    ellipse(d, 712, 718, 800, 806, fill=TERRA + (255,))
    for sx, sy, sr in ((792, 758, 13), (820, 796, 9)):
        star = []
        for i in range(8):
            a = math.pi * i / 4
            rr = sr if i % 2 == 0 else sr * 0.42
            star.append((sx + rr * math.cos(a), sy + rr * math.sin(a)))
        poly(d, star, fill=(250, 226, 178, 255))
    # handle
    d.arc(box(884, 706, 1010, 866), start=-78, end=86,
          fill=TERRA_D + (255,), width=X(34))
    d.arc(box(884, 706, 1010, 866), start=-78, end=86,
          fill=TERRA + (255,), width=X(22))

    # latte surface
    ellipse(d, 500, 592, 952, 744, fill=LATTE_D + (255,))
    ellipse(d, 516, 600, 936, 736, fill=LATTE + (255,))
    ellipse(d, 560, 612, 892, 724, fill=(196, 138, 80, 255))
    # crema swirls
    for bb, a0, a1 in ((box(560, 608, 900, 730), 160, 320),
                       (box(610, 620, 850, 720), 20, 170)):
        d.arc(bb, start=a0, end=a1, fill=(214, 162, 100, 150), width=X(9))

    # THE crooked heart: huge, lopsided, tilted -- the gag
    heart = heart_points(692, 676, 92, crooked=0.50, tilt=19, squash=0.64)
    poly(d, heart, fill=FOAM + (255,), outline=(146, 90, 44, 255), width=5)
    inner = heart_points(692, 676, 66, crooked=0.50, tilt=19, squash=0.64)
    poly(d, inner, fill=(255, 238, 208, 255))
    core = heart_points(686, 678, 40, crooked=0.50, tilt=19, squash=0.64)
    poly(d, core, fill=(240, 205, 160, 255))
    # a stray foam blob that escaped, plus drips trailing off
    blob(d, [(872, 700), (906, 688), (920, 706), (896, 722), (874, 716)],
         fill=FOAM + (255,))
    for cx, cy, r in ((858, 716, 9), (884, 726, 6), (610, 706, 8), (586, 716, 5)):
        ellipse(d, cx - r, cy - r * 0.6, cx + r, cy + r * 0.6, fill=FOAM + (230,))
    # foam highlight
    # (foam sheen comes from the layered heart tones)

    # milk stream arcing from the pitcher spout into the heart
    stream = (bezier((812, 470), (800, 540), (772, 596), (748, 640))
              + bezier((748, 640), (738, 596), (762, 536), (790, 474))[::-1])
    # rebuild as a tapered ribbon: left edge down, right edge back up
    left = bezier((744, 464), (740, 540), (738, 600), (736, 644))
    right = bezier((736, 644), (752, 598), (766, 532), (780, 460))
    poly(d, left + right, fill=(255, 252, 244, 255))
    line(d, bezier((758, 464), (752, 540), (748, 600), (744, 640)),
         (255, 255, 255, 255), 8)
    # splash ripples where the milk lands
    for rx, ry, a in ((40, 13, 150), (64, 21, 90)):
        d.arc(box(742 - rx, 646 - ry, 742 + rx, 646 + ry), start=15, end=345,
              fill=(255, 248, 230, a), width=X(6))
    for cx, cy, r in ((706, 626, 7), (778, 620, 6), (742, 606, 5)):
        ellipse(d, cx - r, cy - r, cx + r, cy + r, fill=(255, 252, 244, 235))

    # steam curls rising off the mug
    for cx, top, a in ((584, 470, 80), (648, 438, 100), (888, 504, 65)):
        curl = bezier((cx, 600), (cx - 34, 556), (cx + 34, 516), (cx - 8, top))
        line(d, curl, (255, 250, 240, a), 10)
        line(d, curl, (255, 255, 252, a), 6)


def draw_pitcher_and_wing(img):
    """Right wing stretched out, gripping a tilted steel milk pitcher."""
    d = ImageDraw.Draw(img, "RGBA")
    # wing reaching from the body to the pitcher
    blob(d, [(588, 540), (686, 458), (784, 424), (818, 454), (742, 514),
             (634, 592)], fill=(128, 80, 48, 255))
    for i in range(3):
        line(d, bezier((632 + i * 46, 566 - i * 26), (692 + i * 42, 518 - i * 24),
                       (744 + i * 36, 488 - i * 20), (786 + i * 24, 468 - i * 14)),
             OWL_DD + (150,), 6)

    # pitcher drawn upright on its own layer, then tipped toward the mug
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    p = ImageDraw.Draw(layer)
    cx, cy = 828, 410
    body = [(cx - 74, cy - 66), (cx + 74, cy - 66), (cx + 58, cy + 78),
            (cx - 58, cy + 78)]
    blob(p, body, fill=STEEL + (255,))
    blob(p, [(cx - 74, cy - 66), (cx - 30, cy - 66), (cx - 36, cy + 78),
             (cx - 58, cy + 78)], fill=(214, 224, 232, 160))
    blob(p, [(cx + 34, cy - 66), (cx + 74, cy - 66), (cx + 58, cy + 78),
             (cx + 26, cy + 78)], fill=(104, 120, 134, 130))
    ellipse(p, cx - 74, cy - 84, cx + 74, cy - 48, fill=STEEL_D + (255,))
    ellipse(p, cx - 62, cy - 80, cx + 62, cy - 52, fill=(255, 250, 238, 255))
    # spout lip on the pouring side + handle behind
    blob(p, [(cx - 74, cy - 66), (cx - 104, cy - 40), (cx - 70, cy - 22)],
         fill=STEEL + (255,))
    p.arc(box(cx + 52, cy - 52, cx + 128, cy + 52), start=-80, end=85,
          fill=STEEL_D + (255,), width=X(17))
    layer = layer.rotate(38, resample=Image.BICUBIC, center=(X(cx), X(cy)))
    img.alpha_composite(layer)

    # wing-tip feathers wrapped over the pitcher handle
    d = ImageDraw.Draw(img, "RGBA")
    for i, (fx, fy) in enumerate(((874, 392), (896, 418), (904, 448))):
        blob(d, [(fx - 34, fy - 14), (fx + 18, fy - 22), (fx + 30, fy + 8),
                 (fx - 16, fy + 22)], fill=OWL_D + (255,))
        line(d, [(fx - 24, fy), (fx + 20, fy - 4)], OWL_DD + (170,), 5)


def draw_foreground(img):
    d = ImageDraw.Draw(img, "RGBA")
    # scattered coffee beans on the counter
    for cx, cy, ang in ((150, 902, 24), (216, 946, -30), (330, 968, 12),
                        (96, 962, 48), (420, 922, -18)):
        bean = [(cx - 26, cy), (cx - 12, cy - 17), (cx + 14, cy - 17),
                (cx + 26, cy), (cx + 12, cy + 17), (cx - 14, cy + 17)]
        poly(d, rotate(bean, cx, cy, ang), fill=(104, 62, 36, 255))
        crease = rotate([(cx - 20, cy), (cx, cy - 5), (cx + 20, cy)], cx, cy, ang)
        line(d, crease, (66, 38, 20, 255), 5)
    # a spoon resting by the saucer
    line(d, [(392, 958), (300, 1000)], STEEL_D + (255,), 13)
    ellipse(d, 366, 930, 428, 972, fill=STEEL + (255,))
    ellipse(d, 378, 938, 416, 964, fill=(214, 224, 232, 255))
    # soft vignette to settle the corners
    vig = Image.new("RGBA", img.size, (0, 0, 0, 0))
    vd = ImageDraw.Draw(vig)
    vd.ellipse(box(-260, -200, 1284, 1224), fill=(0, 0, 0, 0))
    # (drawn as inverse: darken outside a big ellipse via blur trick)
    mask = Image.new("L", (256, 256), 0)
    md = ImageDraw.Draw(mask)
    md.ellipse([-45, -35, 301, 291], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(30)).resize(img.size, Image.BICUBIC)
    dark = Image.new("RGBA", img.size, (84, 44, 20, 66))
    img.paste(dark, (0, 0), Image.eval(mask, lambda v: 255 - v))


def render():
    img = Image.new("RGBA", (CW, CH), WALL_TOP + (255,))
    draw_background(img)
    soft_shadow(img, 440, 828, 270, 40, 100, 18)
    draw_owl(img)
    draw_mug_and_pour(img)
    draw_pitcher_and_wing(img)
    draw_foreground(img)
    return img.convert("RGB").resize((W, H), Image.LANCZOS)


def main():
    out_dir = os.environ.get("MAKEFUN_OUTPUT_DIR", "/output")
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, "entry.png")
    render().save(path, "PNG", optimize=True)
    os.chmod(path, 0o644)


if __name__ == "__main__":
    main()
