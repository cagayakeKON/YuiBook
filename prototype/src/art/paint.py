# 画六本示例书的场景图。每张 1600x1000，主体在横向 66% 处：
# 整张当书架上方的背景，中间裁 2:3 就是封面。运行：python paint.py [书名...]
import sys, os
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, zoom

W, H, SS = 1600, 1000, 3
CX = 1060
here = os.path.dirname(os.path.abspath(__file__))
Y, X = np.mgrid[0:H, 0:W].astype(np.float32)


# ---------- 颜色：在 OKLab 里混合，过渡更干净 ----------
def lin(c): return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
def gam(c): c = np.clip(c, 0, 1); return np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
def hexc(s): s = s.lstrip('#'); return np.array([int(s[i:i + 2], 16) / 255 for i in (0, 2, 4)], np.float32)
M1 = np.array([[.4122214708, .5363325363, .0514459929], [.2119034982, .6806995451, .1073969566], [.0883024619, .2817188376, .6299787005]])
M2 = np.array([[.2104542553, .7936177850, -.0040720468], [1.9779984951, -2.4285922050, .4505937099], [.0259040371, .7827717662, -.8086757660]])
I1, I2 = np.linalg.inv(M1), np.linalg.inv(M2)
def lab(c): return np.cbrt(lin(np.asarray(c)) @ M1.T) @ M2.T
def unlab(c): return gam(((c @ I2.T) ** 3) @ I1.T).astype(np.float32)


def ramp(t, stops):
    """t 是 0..1 的场，stops 是 [(位置, 颜色)]"""
    p = [s[0] for s in stops]; c = np.array([lab(hexc(s[1])) for s in stops])
    return unlab(np.stack([np.interp(t, p, c[:, i]) for i in range(3)], -1))


def fbm(sx, sy, octv=5, seed=0, gain=.5):
    r = np.random.default_rng(seed); out = np.zeros((H, W), np.float32); a = 1; tot = 0
    for o in range(octv):
        gw, gh = max(2, int(W / sx * 2 ** o)) + 3, max(2, int(H / sy * 2 ** o)) + 3
        if gw > W * 1.5 or gh > H * 1.5: break
        g = r.random((gh, gw)).astype(np.float32)
        z = zoom(g, (H / (gh - 3) , W / (gw - 3)), order=3)[:H, :W]
        out += a * z; tot += a; a *= gain
    out /= tot; lo, hi = np.percentile(out, [1, 99])
    return np.clip((out - lo) / (hi - lo), 0, 1)


def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def blur(m, s): return gaussian_filter(m, s)
def over(img, c, m):
    c = hexc(c) if isinstance(c, str) else c
    return img * (1 - m[..., None]) + c * m[..., None]
def add(img, c, m): return 1 - (1 - img) * (1 - np.clip(hexc(c) * m[..., None], 0, 1))
def ball(x, y, r, soft=1.2): return np.clip((r - np.hypot(X - x, Y - y)) / soft + .5, 0, 1)
def glow(x, y, r, p=2, sy=1): return 1 / (1 + (np.hypot(X - x, (Y - y) / sy) / r) ** p)


def bez(*pts, n=40):
    """(起点)(控制)(控制)(终点)(控制)(控制)(终点)……"""
    out = [pts[0]]; p = pts[0]; t = np.linspace(0, 1, n)[1:, None]
    for i in range(1, len(pts), 3):
        a, b, c, d = map(np.array, (p, pts[i], pts[i + 1], pts[i + 2]))
        out += [tuple(q) for q in (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d]; p = pts[i + 2]
    return out


def mask(fn):
    im = Image.new('L', (W * SS, H * SS)); d = ImageDraw.Draw(im); k = SS
    class D:
        def poly(s, pts, v=255): d.polygon([(x * k, y * k) for x, y in pts], fill=v)
        def line(s, pts, w, v=255): d.line([(x * k, y * k) for x, y in pts], fill=v, width=max(1, round(w * k)), joint='curve')
        def disc(s, x, y, r, v=255): d.ellipse([(x - r) * k, (y - r) * k, (x + r) * k, (y + r) * k], fill=v)
        def rect(s, x0, y0, x1, y1, v=255): d.rectangle([x0 * k, y0 * k, x1 * k, y1 * k], fill=v)
    fn(D()); return np.asarray(im.resize((W, H), Image.BOX), np.float32) / 255


def stars(n, seed, lo=0, hi=H, pw=5, big=1.0):
    r = np.random.default_rng(seed); s = np.zeros((H, W), np.float32)
    x, y, b = r.integers(2, W - 2, n), r.integers(lo, hi, n), r.random(n) ** pw
    np.add.at(s, (y, x), b * 5)
    return np.clip(gaussian_filter(s, .75) * 2.6 + gaussian_filter(s * (s > 3.2), 3.6) * 10 * big, 0, 1)


def save(img, name):
    r = np.random.default_rng(9)
    g = gaussian_filter(r.normal(0, 1, (H, W)).astype(np.float32), .55)
    img = np.clip(img + g[..., None] * .016, 0, 1)
    im = Image.fromarray((img * 255 + .5).astype(np.uint8))
    im.save(os.path.join(here, name + '.webp'), quality=80, method=6)
    return im


# ---------- 夢十夜：日落在海面上 ----------
def yume():
    hz = 640
    n = fbm(900, 70, 5, 3); n2 = fbm(1500, 130, 5, 8)
    t = np.clip(Y / hz + (n - .5) * .10, 0, 1)
    img = ramp(t, [(0, '#0f1236'), (.3, '#2c235c'), (.55, '#6d3271'), (.76, '#c6546c'), (.9, '#f0896a'), (1, '#fbc188')])
    img = add(img, '#ff8a5c', glow(CX, 500, 330, 2.4) * .42)
    sx, sy, sr = CX, 470, 158
    sun = ball(sx, sy, sr)
    img = add(img, '#ff4a35', blur(sun, 46) * .75)
    img = img * (1 - sun[..., None]) + ramp(np.clip((Y - sy + sr) / (2 * sr), 0, 1), [(0, '#ff6a45'), (.5, '#ee2f3e'), (1, '#c4163f')]) * sun[..., None]
    # 横过太阳的薄云
    c = smooth(.58, .9, n2) * smooth(180, 520, Y) * smooth(hz + 4, hz - 90, Y)
    img = over(img, ramp(np.clip(Y / hz, 0, 1), [(0, '#3a2a63'), (.6, '#8b3f74'), (1, '#f3a07a')]), c * .62)
    img = add(img, '#ffffff', stars(420, 5, 0, 330, 7) * smooth(340, 60, Y) * .9)
    # 海
    d = np.clip((Y - hz) / (H - hz), 0, 1)
    sea = ramp(d, [(0, '#e98a78'), (.1, '#a04a72'), (.35, '#4c2a62'), (.7, '#1f1a47'), (1, '#0c0f2e')])
    rp = np.zeros((H, W), np.float32)
    for k, (sxx, syy, sd) in enumerate([(260, 9, 1), (150, 6, 2), (420, 20, 4)]):
        rp += fbm(sxx, syy, 2, sd + 20) * (1, .7, .9)[k]
    rp /= 2.6
    sea = sea * (.80 + .42 * rp[..., None])
    w = 40 + d * 250
    col = np.exp(-((X - sx) / w) ** 2)
    streak = smooth(.50 + .10 * d, .60 + .12 * d, rp + col * .13 - .03)
    sea = add(sea, '#ff6a48', col * streak * (1 - d * .55) * 1.05)
    sea = add(sea, '#ffd9a8', np.exp(-((X - sx) / (w * .42)) ** 2) * smooth(.60, .70, rp) * (1 - d) * .8)
    sm = smooth(hz - 1, hz + 1, Y); img = img * (1 - sm[..., None]) + sea * sm[..., None]
    img = add(img, '#ffc79a', np.exp(-((Y - hz) / 3.2) ** 2) * (.25 + .6 * np.exp(-((X - sx) / 420) ** 2)))
    # 近处的一枝白百合
    def stem(D):
        D.line(bez((905, 1010), (915, 930), (900, 860), (868, 800)), 5)
        D.poly(bez((908, 965), (870, 930), (815, 920), (775, 935), (820, 935), (870, 950), (908, 985)))
        D.poly(bez((906, 930), (930, 890), (965, 868), (1002, 866), (970, 884), (935, 910), (908, 950)))
    img = over(img, '#0b1030', mask(stem))
    # 侧面看的百合：喇叭形，花瓣尖向外翻
    x, y = 866, 802
    def back_(D):
        D.poly(bez((x - 6, y - 40), (x - 34, y - 92), (x - 30, y - 128), (x - 22, y - 150), (x - 4, y - 122), (x + 6, y - 84), (x + 4, y - 40)))
        D.poly(bez((x + 4, y - 40), (x + 26, y - 88), (x + 40, y - 118), (x + 58, y - 134), (x + 52, y - 104), (x + 34, y - 62), (x + 14, y - 34)))
    def pet(D):
        D.poly(bez((x, y + 4), (x - 12, y - 14), (x - 20, y - 44), (x - 34, y - 74), (x - 48, y - 100), (x - 82, y - 112), (x - 102, y - 92), (x - 74, y - 94), (x - 52, y - 70), (x - 30, y - 34), (x - 16, y - 12), (x - 8, y + 2), (x, y + 4)))
        D.poly(bez((x, y + 4), (x + 12, y - 12), (x + 24, y - 38), (x + 40, y - 60), (x + 58, y - 84), (x + 92, y - 88), (x + 108, y - 62), (x + 82, y - 70), (x + 60, y - 48), (x + 32, y - 18), (x + 18, y - 2), (x + 8, y + 4), (x, y + 4)))
        D.poly(bez((x, y + 4), (x - 14, y - 10), (x - 24, y - 40), (x - 32, y - 72), (x - 30, y - 96), (x - 8, y - 118), (x + 8, y - 126), (x + 18, y - 108), (x + 34, y - 84), (x + 36, y - 58), (x + 26, y - 34), (x + 14, y - 6), (x, y + 4)))
    bk = mask(back_); img = over(img, '#c58fb0', bk)
    p = mask(pet)
    img = add(img, '#ffd7c4', blur(p, 26) * .35)
    lit = ramp(np.clip((Y - 684 + .25 * (X - 866)) / 125, 0, 1), [(0, '#fff6ec'), (.55, '#f6d3cf'), (1, '#a06a94')])
    img = img * (1 - np.minimum(1, p * 1.0)[..., None]) + lit * p[..., None]
    def pistil(D):
        for dx, l in ((-9, 34), (3, 42), (15, 32)): D.line(bez((x + 1, y - 78), (x + dx * .3, y - 96), (x + dx * .7, y - 78 - l * .8), (x + dx, y - 80 - l)), 1.6); D.disc(x + dx, y - 82 - l, 3)
    img = over(img, '#f0a04a', mask(pistil) * .9)
    return save(img, 'yume')


# ---------- 羅生門：雨里的城门 ----------
def rasho():
    n = fbm(700, 260, 6, 11); n2 = fbm(500, 120, 5, 17)
    t = np.clip(Y / 760 + (n - .5) * .34, 0, 1)
    img = ramp(t, [(0, '#0b141d'), (.28, '#1b3140'), (.6, '#3f6470'), (.85, '#87a39f'), (1, '#c9c7a8')])
    img = add(img, '#ffc27a', glow(CX, 700, 210, 2.6, .8) * .55)
    # 远处的城墙和树
    far = mask(lambda D: (D.poly([(0, 700)] + [(x, 668 - 26 * np.sin(x / 90) - 18 * np.sin(x / 37 + 1)) for x in range(0, 1601, 12)] + [(1600, 1000), (0, 1000)]),))
    img = over(img, '#4d6b70', blur(far, 3) * .8)
    fog = smooth(.35, .9, n2) * np.exp(-((Y - 690) / 70) ** 2)
    img = over(img, '#a9b9ae', fog * .5)
    g0 = 792
    def gate(D):
        c = CX
        for s in (-1, 1):
            m = lambda x: c + s * x
            # 下层屋檐
            D.poly(bez((m(0), 470), (m(120), 474), (m(205), 512), (m(330), 505), (m(352), 502), (m(366), 494), (m(378), 482), (m(372), 520), (m(352), 540), (m(320), 546), (m(210), 552), (m(100), 552), (m(0), 552)))
            # 上层
            D.poly([(m(0), 380), (m(168), 380), (m(168), 480), (m(0), 480)])
            D.poly(bez((m(0), 246), (m(70), 250), (m(130), 330), (m(276), 342), (m(296), 342), (m(310), 334), (m(322), 322), (m(316), 358), (m(296), 376), (m(264), 382), (m(180), 388), (m(90), 388), (m(0), 388)))
            D.poly([(m(0), 236), (m(92), 236), (m(104), 222), (m(112), 224), (m(108), 262), (m(0), 262)])
            # 柱
            for x, w in ((60, 17), (150, 17), (240, 18)):
                D.rect(min(m(x), m(x + w)), 548, max(m(x), m(x + w)), g0)
            D.rect(min(m(0), m(268)), 548, max(m(0), m(268)), 582)
            D.poly([(m(0), g0 - 16), (m(292), g0 - 16), (m(330), g0 + 14), (m(0), g0 + 14)])
        D.poly([(c - 60, 582), (c - 150, 582), (c - 150, 700), (c - 118, 726), (c - 130, 780), (c - 60, 780)])
    g = mask(gate)
    # 门里的火光
    img = add(img, '#ff9a3d', glow(CX + 8, 742, 62, 2.2) * .95)
    img = add(img, '#ffe2a6', glow(CX + 8, 752, 17, 2.6) * 1.0)
    gc = ramp(np.clip((Y - 220) / 580, 0, 1), [(0, '#070d13'), (.6, '#0c161d'), (1, '#1b1a18')])
    img = img * (1 - g[..., None]) + gc * g[..., None]
    rim = np.clip(g - np.roll(g, 3, 0), 0, 1); img = add(img, '#8fb0b4', rim * .42)
    img = add(img, '#ff9a3d', g * glow(CX + 8, 745, 120, 3) * .30)
    # 屋顶瓦垄
    tile = (np.sin((X - CX) / 5.2) > .55) * g * ((Y > 262) & (Y < 372) | (Y > 486) & (Y < 540))
    img = add(img, '#6d8b92', blur(tile.astype(np.float32), .7) * .035)
    # 湿的地面，倒影
    gm = smooth(g0 + 8, g0 + 16, Y)
    yy = np.clip((2 * g0 + 20 - Y), 0, H - 1).astype(int); rip = fbm(180, 7, 3, 31)
    xx = np.clip(X + (rip - .5) * 34 * np.clip((Y - g0) / 120, 0, 1), 0, W - 1).astype(int)
    ref = np.stack([blur(img[yy, xx, i], (5, 1.5)) for i in range(3)], -1)
    ground = ref * (.36 + .30 * rip[..., None]) + hexc('#0a1218') * .55
    img = img * (1 - gm[..., None]) + ground * gm[..., None]
    img = add(img, '#ffae5c', gm * np.exp(-((X - CX - 8) / 46) ** 2) * smooth(.42, .72, rip) * np.exp(-(Y - g0) / 130) * .9)
    # 乌鸦
    def crow(D):
        for x, y, s in [(1345, 210, 1), (1392, 258, .7), (1290, 172, .6), (742, 236, .8), (700, 286, .55), (1310, 300, .5)]:
            D.poly(bez((x - 26 * s, y - 8 * s), (x - 14 * s, y - 12 * s), (x - 6 * s, y - 4 * s), (x, y + 1), (x + 7 * s, y - 6 * s), (x + 15 * s, y - 14 * s), (x + 27 * s, y - 13 * s), (x + 16 * s, y - 6 * s), (x + 8 * s, y + 3 * s), (x + 1, y + 7 * s), (x - 6 * s, y + 3 * s), (x - 15 * s, y - 5 * s), (x - 26 * s, y - 8 * s)))
    img = over(img, '#0a1117', mask(crow) * .9)
    # 雨
    r = np.random.default_rng(4)
    for cnt, L, w, a, bl in [(900, 26, .5, .20, .3), (330, 60, .8, .26, .5), (60, 130, 1.8, .20, 1.6)]:
        xs, ys = r.integers(-50, W + 90, cnt), r.integers(-120, H, cnt)
        m = mask(lambda D: [D.line([(x, y), (x - L * .16, y + L)], w) for x, y in zip(xs, ys)])
        img = add(img, '#d8e6e4', blur(m, bl) * a)
    return save(img, 'rasho')


# ---------- 銀河鉄道の夜 ----------
def ginga():
    a = np.radians(-35); ox, oy = CX - 30, 360
    u = (X - ox) * np.cos(a) + (Y - oy) * np.sin(a); v = -(X - ox) * np.sin(a) + (Y - oy) * np.cos(a)
    n, n2, n3 = fbm(420, 420, 7, 41, .58), fbm(260, 260, 7, 47, .6), fbm(900, 700, 5, 53)
    img = ramp(np.clip(Y / H + (n3 - .5) * .22, 0, 1), [(0, '#060a24'), (.4, '#0d1a4a'), (.72, '#1c4378'), (.9, '#3f86a0'), (1, '#9fd0bd')])
    vv = v + (n - .5) * 190
    band = np.exp(-(vv / 135) ** 2)
    img = add(img, '#3f64c8', band * (.30 + .55 * n))
    img = add(img, '#c05aa8', np.exp(-((vv + 70) / 90) ** 2) * n2 ** 1.6 * .62)
    img = add(img, '#39b8c6', np.exp(-((vv - 95) / 100) ** 2) * n ** 1.8 * .55)
    core = np.exp(-(vv / 58) ** 2) * (.35 + .65 * n2)
    img = add(img, '#ffe0b8', core * .74)
    dust = smooth(.52, .80, n2 * .6 + n * .4) * np.exp(-((v + 6 + (n - .5) * 80) / 46) ** 2)
    img = over(img, '#0b1238', dust * .72)
    r = np.random.default_rng(12); s = np.zeros((H, W), np.float32)
    k = 26000; xs, ys = r.integers(0, W, k), r.integers(0, 800, k); keep = r.random(k) < band[ys, xs] * .8 + .03
    np.add.at(s, (ys[keep], xs[keep]), r.random(keep.sum()) ** 5 * 3.2)
    img = add(img, '#f3f6ff', np.clip(gaussian_filter(s, .7) * 2.4, 0, 1))
    img = add(img, '#ffffff', stars(1500, 77, 0, 780, 9, 1.3) * smooth(820, 560, Y))
    # 山
    def ridge(base, amp, seed):
        rr = np.random.default_rng(seed); ph = rr.random(4) * 6
        return [(x, base - amp * (np.sin(x / 260 + ph[0]) + .5 * np.sin(x / 118 + ph[1]) + .22 * np.sin(x / 47 + ph[2]) + .1 * np.sin(x / 19 + ph[3]))) for x in range(0, W + 1, 6)]
    for base, amp, sd, c, bl in [(770, 34, 3, '#235078', 2.2), (815, 26, 6, '#12305a', 1.2)]:
        img = over(img, c, blur(mask(lambda D: D.poly([(0, H)] + ridge(base, amp, sd) + [(W, H)])), bl))
    # 高架桥和列车
    def by(x): return 838 - 0.045 * (x - 200) - 18 * np.sin((x - 200) / 620)
    def bridge(D):
        top = [(x, by(x)) for x in range(-10, W + 11, 10)]
        D.poly(top + [(x, by(x) + 13) for x in range(W + 10, -11, -10)])
        for x in range(-40, W + 60, 92):
            D.rect(x - 7, by(x), x + 7, H)
            y0 = by(x + 46) + 13
            arc = [(x + 7 + 78 * k / 24, y0 + 50 - 46 * np.sin(np.pi * k / 24)) for k in range(25)]
            D.poly([(x + 7, y0 - 3)] + arc + [(x + 85, y0 - 3)])
    img = over(img, '#081433', mask(bridge))
    x0 = 690
    def cars(D, win=False):
        for c in range(7):
            L = 118; xa = x0 + c * (L + 7); xb = xa + L; ya, yb_ = by(xa), by(xb); f = lambda x: ya + (yb_ - ya) * (x - xa) / L
            if not win:
                if c < 6: D.poly([(xa, f(xa) - 47), (xa + 5, f(xa) - 53), (xb - 5, f(xb) - 53), (xb, f(xb) - 47), (xb, f(xb) - 7), (xa, f(xa) - 7)])
                else:
                    D.poly([(xa, f(xa) - 54), (xa + 34, f(xa) - 54), (xa + 34, f(xa) - 42), (xb - 6, f(xb) - 40), (xb, f(xb) - 32), (xb + 6, f(xb) - 7), (xa, f(xa) - 7)])
                    D.poly([(xb - 26, f(xb) - 40), (xb - 28, f(xb) - 62), (xb - 12, f(xb) - 62), (xb - 14, f(xb) - 40)]); D.disc(xb - 52, f(xb) - 42, 7)
                for q in np.arange(xa + 14, xb, 22): D.disc(q, f(q) - 6, 6)
            elif c < 6:
                for q in range(6): x = xa + 9 + q * 17.6; D.poly([(x, f(x) - 41), (x + 11.5, f(x) - 41), (x + 11.5, f(x) - 24), (x, f(x) - 24)])
            else: D.poly([(xa + 8, f(xa) - 45), (xa + 24, f(xa) - 45), (xa + 24, f(xa) - 30), (xa + 8, f(xa) - 30)])
    img = over(img, '#060d26', mask(cars)); wm = mask(lambda D: cars(D, True))
    img = add(img, '#ffb546', blur(wm, 13) * .95); img = over(img, '#ffe08a', wm)
    hx = x0 + 6 * 125 + 122; hy = by(hx) - 26
    beam = np.clip(1 - np.abs((Y - hy) + (X - hx) * .045) / (6 + np.clip(X - hx, 0, 1e4) * .16), 0, 1) * (X > hx) * np.exp(-(X - hx) / 190)
    img = add(img, '#ffe9b0', beam * .55); img = add(img, '#fff1c8', glow(hx, hy, 9, 2.4) * .95)
    # 烟汇进银河
    sm = np.zeros((H, W), np.float32); r = np.random.default_rng(3); hx2 = hx - 26
    for i in range(80):
        t = i / 79; x = hx2 - 520 * t ** 1.15; y = by(hx2) - 66 - 215 * t ** .72
        sm = np.maximum(sm, np.exp(-(((X - x - r.normal(0, 9)) / (11 + 66 * t)) ** 2 + ((Y - y - r.normal(0, 7)) / (9 + 38 * t)) ** 2)) * (1 - t) ** .8)
    img = add(img, '#cfe3f2', sm * (.35 + .65 * n2) * .55)
    # 河水映着窗光
    rv = smooth(905, 930, Y); rip = fbm(150, 6, 3, 61)
    img = img * (1 - rv[..., None] * .8) + ramp(np.clip((Y - 905) / 95, 0, 1), [(0, '#3b7f9c'), (.4, '#173a68'), (1, '#070e2a')]) * rv[..., None] * .8 * (.7 + .55 * rip[..., None])
    img = add(img, '#ffc860', rv * smooth(.55, .74, rip) * ((X > x0) & (X < hx + 60)) * np.exp(-(Y - 905) / 60) * .62)
    return save(img, 'ginga')


# ---------- 吾輩は猫である：圆窗前的猫 ----------
def neko():
    n = fbm(600, 600, 6, 71); fine = fbm(30, 30, 4, 73)
    fl = 770
    img = ramp(np.clip(Y / fl + (n - .5) * .25, 0, 1), [(0, '#24140f'), (.5, '#3f2215'), (1, '#5a3019')]) * (.94 + .1 * fine[..., None])
    wx, wy, wr = CX, 400, 292
    win = ball(wx, wy, wr)
    sky = ramp(np.clip((Y - 108) / 584 + (n - .5) * .12, 0, 1), [(0, '#e8842c'), (.4, '#f7ae3e'), (.72, '#ffd270'), (1, '#ffe9ab')])
    sky = add(sky, '#fff6cf', glow(wx + 110, 520, 96, 2.4) * .95)
    # 窗外的竹影，远近两层
    r = np.random.default_rng(8)
    def bamboo(D, seed, xs, w, L):
        q = np.random.default_rng(seed)
        for x in xs:
            D.line([(x, 60), (x + 16, 720)], w)
            for y in range(110, 640, 62):
                for _ in range(3):
                    an = np.radians(q.uniform(15, 70)) if q.random() < .5 else np.radians(q.uniform(110, 165)); l = L * q.uniform(.7, 1.15); yy = y + q.uniform(-20, 20)
                    ex, ey = x + np.cos(an) * l, yy + np.sin(an) * l; nx, ny = -np.sin(an) * l * .075, np.cos(an) * l * .075; mx, my = (x + ex) / 2, (yy + ey) / 2
                    D.poly([(x, yy), (mx + nx, my + ny), (ex, ey), (mx - nx, my - ny)])
    sky = over(sky, '#c9731d', blur(mask(lambda D: bamboo(D, 1, (845, 960, 1215, 1300), 7, 88)), 5) * .55)
    sky = over(sky, '#6e3a12', blur(mask(lambda D: bamboo(D, 2, (806, 1285), 10, 112)), 1.4) * .88)
    img = add(img, '#ff9d3a', blur(win, 60) * .55)
    img = img * (1 - win[..., None]) + sky * win[..., None]
    ring = ball(wx, wy, wr + 15) - win; img = over(img, ramp(np.clip((Y - 100) / 600, 0, 1), [(0, '#1a0d08'), (1, '#6b3b1a')]), np.clip(ring, 0, 1))
    bars = mask(lambda D: (D.rect(wx - 3, 100, wx + 3, 700), D.rect(700, wy - 63, 1400, wy - 57))) * win
    img = over(img, '#3a1d0e', bars * .92)
    # 地板和落在上面的光
    fm = smooth(fl - 1, fl + 1, Y); dd = np.clip((Y - fl) / (H - fl), 0, 1)
    floor = ramp(dd, [(0, '#4a2714'), (.5, '#2e180f'), (1, '#170c09')]); grain = np.sin((Y - fl) * 1.55 + fine * 2.2) * .5 + .5
    floor = floor * (.88 + .2 * grain[..., None])
    e = np.hypot((X - wx + (Y - fl) * .55) / 360, (Y - 905) / 96); lit = smooth(1.06, .86, e)
    floor = add(floor, '#ffab42', lit * (.62 + .25 * grain))
    img = img * (1 - fm[..., None]) + floor * fm[..., None]
    img = over(img, '#160b07', np.exp(-((Y - fl) / 3) ** 2) * .8)
    # 猫：坐着的背影，头微微偏过去
    def cat(D):
        D.poly(bez((968, 842), (930, 838), (922, 780), (934, 722), (946, 660), (978, 622), (1000, 588),
                   (984, 566), (976, 536), (980, 506), (980, 480), (978, 454), (984, 430), (1002, 438), (1020, 454), (1032, 470),
                   (1050, 464), (1072, 463), (1090, 468), (1102, 450), (1118, 434), (1136, 424), (1144, 450), (1142, 480), (1140, 508),
                   (1146, 540), (1136, 572), (1116, 594), (1150, 630), (1182, 680), (1190, 740), (1196, 790), (1190, 836), (1150, 842), (1090, 850), (1020, 850), (968, 842)))
    def tail(D): D.line(bez((1168, 826), (1240, 846), (1300, 826), (1296, 772), (1293, 742), (1266, 738), (1262, 762)), 23); D.disc(1262, 762, 11.5)
    c = np.maximum(mask(cat), mask(tail))
    sh = np.roll(np.roll(c, 0, 0), 0, 1)
    shadow = mask(lambda D: D.poly(bez((960, 838), (900, 880), (820, 940), (760, 1010), (900, 1010), (980, 1010), (1080, 1010), (1120, 940), (1160, 890), (1200, 838))))
    img = over(img, '#120807', blur(shadow, 9) * fm * .74)
    img = over(img, '#0d0706', c)
    # 逆光的毛边
    edge = np.clip(blur(c, 1.6) - blur(c, 5.5), 0, 1) * c
    side = np.clip(c - np.roll(np.roll(c, 4, 1), 5, 0), 0, 1); img = add(img, '#ffb650', blur(side, 1.1) * .85)
    side2 = np.clip(c - np.roll(c, -4, 1), 0, 1); img = add(img, '#ffcf7a', blur(side2, 1.0) * .75)
    # 空气里的光尘
    img = add(img, '#ffdf9a', stars(170, 21, 200, 960, 4, 1.4) * smooth(560, 120, np.abs(X - wx)) * (1 - c) * .55)
    return save(img, 'neko')


# ---------- 绿野仙踪：黄砖路通向翡翠城 ----------
def oz():
    n = fbm(1100, 170, 6, 81); hz = 600
    img = ramp(np.clip(Y / hz + (n - .5) * .24, 0, 1), [(0, '#04262f'), (.3, '#0a4d52'), (.6, '#1f9079'), (.84, '#8fd9a0'), (1, '#f6efb0')])
    img = add(img, '#ffffff', stars(260, 6, 0, 260, 7) * smooth(280, 40, Y) * .8)
    cy = 606
    img = add(img, '#d8ffb8', glow(CX, 520, 210, 2.6) * .75)
    # 光束
    ang = np.arctan2(Y - 560, X - CX); ray = np.clip(np.sin(ang * 23 + 1.2) * .5 + np.sin(ang * 41) * .3, 0, 1) * (Y < 560) * glow(CX, 560, 330, 3)
    img = add(img, '#eaffc0', blur(ray, 4) * .32)
    T = [(-172, 40, 116), (-128, 34, 176), (-88, 44, 232), (-40, 40, 306), (6, 54, 396), (58, 42, 318), (102, 44, 246), (146, 34, 186), (182, 40, 124)]; T = [(x, w, h * .80) for x, w, h in T]
    def tower(D, half=0, inner=0):
        for x, w, h in T:
            c = CX + x; top = cy - h; k = w / 2; sp = top + w * 1.25
            if half: D.poly([(c, top), (c + k, sp), (c + k, cy + 20), (c, cy + 20)])
            elif inner: D.poly([(c - k * .55, sp + 14), (c - k * .12, sp + 6), (c - k * .12, cy), (c - k * .55, cy)])
            else: D.poly([(c, top), (c + k, sp), (c + k, cy + 20), (c - k, cy + 20), (c - k, sp)]); D.line([(c, top - w * .5), (c, top + 4)], 2)
    # 后排的塔
    back = mask(lambda D: [D.poly([(CX + x, cy - h), (CX + x + w, cy - h + w * 1.6), (CX + x + w, cy), (CX + x - w, cy), (CX + x - w, cy - h + w * 1.6)]) for x, w, h in [(-150, 13, 200), (-106, 12, 262), (-62, 14, 330), (-18, 14, 380), (34, 15, 372), (80, 13, 300), (124, 12, 250), (166, 12, 190)] for h in [h * .80]])
    img = over(img, '#5fc79b', blur(back, .8) * .8)
    a, b, c = mask(tower), mask(lambda D: tower(D, 1)), mask(lambda D: tower(D, 0, 1))
    tt = np.clip((Y - 200) / 400, 0, 1)
    img = img * (1 - a[..., None]) + ramp(tt, [(0, '#e9ffd6'), (.35, '#8df0b4'), (1, '#1f9f78')]) * a[..., None]
    img = img * (1 - b[..., None]) + ramp(tt, [(0, '#58cf98'), (.4, '#1b9a73'), (1, '#0a5c50')]) * b[..., None]
    img = add(img, '#f4ffd8', c * .5)
    r = np.random.default_rng(2)
    wm = mask(lambda D: [D.rect(CX + x + o, y, CX + x + o + 3.4, y + 6) for x, w, h in T for o in (5, 12) for y in range(int(cy - h + w * 1.6 + 12), cy - 8, 17) if r.random() < .6 and o < w / 2 - 4])
    img = add(img, '#fff2a0', blur(wm, 3) * .9); img = over(img, '#fff7c2', wm)
    # 山丘
    def hill(base, amp, L, ph): return [(x, base - amp * np.sin(x / L + ph) - amp * .3 * np.sin(x / (L * .37) + ph * 2)) for x in range(0, W + 1, 8)]
    for base, amp, L, ph, c0, c1 in [(628, 13, 210, .4, '#6cc08a', '#1f7a5c'), (688, 30, 300, 2.2, '#1f8a5f', '#0d4f42'), (800, 46, 380, 4.0, '#126048', '#062d2c')]:
        m = mask(lambda D: D.poly([(0, H)] + hill(base, amp, L, ph) + [(W, H)]))
        img = img * (1 - m[..., None]) + ramp(np.clip((Y - base + amp) / 170, 0, 1), [(0, c0), (1, c1)]) * m[..., None] * (.9 + .16 * fbm(60, 16, 3, int(base))[..., None])
    # 黄砖路：从近到远绕两个弯
    s = np.linspace(0, 1, 260); py = 1010 - (1010 - 612) * s ** .62
    px = CX - 210 * np.sin(s * 6.6 + .55) * (1 - s) ** 1.05 * 1.25 - 40 * (1 - s); hw = 4 + 150 * (1 - s) ** 1.7
    road = mask(lambda D: D.poly(list(zip(px - hw, py)) + list(zip((px + hw)[::-1], py[::-1]))))
    tc = np.clip((Y - 612) / 390, 0, 1)
    iy = np.interp(Y[:, 0], py[::-1], np.arange(260)[::-1]); cxr = np.interp(iy, np.arange(260), px)[:, None]; hr = np.interp(iy, np.arange(260), hw)[:, None]
    row = np.floor(iy / 5.2)[:, None]; uu = (X - cxr) / hr; bu = (uu * 3.2 + (row % 2) * .5) % 1; bv = (iy / 5.2 % 1)[:, None]
    mort = np.maximum(smooth(.075, .02, np.minimum(bu, 1 - bu)), smooth(.13, .03, np.minimum(bv, 1 - bv)) * np.ones_like(X)) * smooth(.12, .4, tc)
    rc = ramp(tc, [(0, '#fff3b0'), (.35, '#ffd34d'), (1, '#e79a1e')]) * (1 - .26 * mort[..., None]) * (1 - .22 * smooth(.2, 1, uu)[..., None])
    img = add(img, '#ffd860', blur(road, 22) * .30); img = img * (1 - road[..., None]) + rc * road[..., None]
    # 罂粟
    r = np.random.default_rng(19); P = [(x, y) for x, y in zip(r.integers(0, W, 900), r.integers(800, 1000, 900)) if road[min(y, 999), x] < .05]
    pm = mask(lambda D: [D.disc(x, y, 1.2 + (y - 790) / 42 * r.uniform(.6, 1.1)) for x, y in P if y > 850 - 40 * np.sin(x / 90)])
    img = over(img, '#e8412f', pm * .95); img = add(img, '#ff9a70', np.clip(pm - np.roll(pm, 2, 0), 0, 1) * .6)
    return save(img, 'oz')


# ---------- 爱丽丝：掉进兔子洞时往上看 ----------
def alice():
    ox, oy = CX + 6, 452
    n = fbm(300, 300, 6, 91); n2 = fbm(120, 120, 5, 93)
    ang = np.arctan2(Y - oy, (X - ox)); d = np.hypot(X - ox, (Y - oy) * 1.02)
    wob = 1 + .055 * np.sin(ang * 3 + 1) + .035 * np.sin(ang * 7 + 2) + .02 * np.sin(ang * 13)
    q = d / wob; R = 172
    depth = np.clip((q - R) / 600, 0, 1)
    img = ramp(np.clip(depth ** .62 + (n - .5) * .10, 0, 1), [(0, '#ff9f8c'), (.12, '#c45f86'), (.32, '#6b3a80'), (.6, '#2c2360'), (1, '#0d1036')])
    # 洞壁：一圈圈的土层和树根
    lay = np.sin(np.log(np.maximum(q, 1) / R + .25) * 21 + (n - .5) * 5) * .5 + .5
    img = img * (.80 + .34 * (lay * smooth(0, .1, depth))[..., None]) * (.88 + .22 * n2[..., None])
    rays = (np.sin(ang * 9 + n * 2.4) * .5 + .5) ** 3 * np.exp(-np.maximum(q - R, 0) / 260)
    img = add(img, '#ffc3a0', rays * .38)
    r = np.random.default_rng(14)
    def roots(D):
        for i in range(26):
            a0 = r.uniform(0, 6.28); rr = r.uniform(1.15, 2.1) * R; L = r.uniform(90, 280); pts = []
            for k in range(22): t = k / 21; aa = a0 + .16 * np.sin(t * 5 + i) + .10 * t; pts.append((ox + np.cos(aa) * (rr + L * t), oy + np.sin(aa) * (rr + L * t)))
            for k in range(21): D.line(pts[k:k + 2], 1.2 + 5.5 * k / 21)
    img = over(img, '#1d1748', blur(mask(roots), .8) * .55)
    # 洞口的天空
    hole = np.clip((R - q) / 2 + .5, 0, 1)
    sky = ramp(np.clip((Y - oy + R) / (2 * R) + (n - .5) * .3, 0, 1), [(0, '#8fd6e6'), (.45, '#ffe6c0'), (1, '#ffb79a')])
    cl = smooth(.5, .8, fbm(190, 90, 5, 97)); sky = over(sky, '#fffaf0', cl * .85)
    img = add(img, '#ffc9a8', blur(hole, 42) * .8)
    img = img * (1 - hole[..., None]) + sky * hole[..., None]
    # 洞沿的草，和探头的兔子
    def grass(D):
        for i in range(210):
            a0 = r.uniform(0, 6.28); w0 = 1 + .055 * np.sin(a0 * 3 + 1) + .035 * np.sin(a0 * 7 + 2) + .02 * np.sin(a0 * 13); e = R * w0; l = r.uniform(9, 30); b = a0 + r.uniform(-.09, .09)
            D.poly([(ox + np.cos(a0 - .013) * (e + 5), oy + np.sin(a0 - .013) * (e + 5)), (ox + np.cos(b) * (e - l), oy + np.sin(b) * (e - l)), (ox + np.cos(a0 + .013) * (e + 5), oy + np.sin(a0 + .013) * (e + 5))])
    img = over(img, '#3b2a63', mask(grass) * .95)
    def rabbit(D):
        x, y = ox - 62, oy + 128
        D.poly(bez((x - 44, y + 44), (x - 50, y + 4), (x - 30, y - 22), (x - 4, y - 24), (x + 26, y - 26), (x + 46, y - 2), (x + 42, y + 44)))
        D.poly(bez((x - 22, y - 14), (x - 48, y - 60), (x - 46, y - 108), (x - 28, y - 116), (x - 10, y - 104), (x - 4, y - 60), (x - 4, y - 16)))
        D.poly(bez((x + 2, y - 16), (x + 4, y - 62), (x + 20, y - 104), (x + 38, y - 104), (x + 52, y - 92), (x + 42, y - 44), (x + 22, y - 12)))
    rb = mask(rabbit); img = over(img, '#2b2058', rb)
    img = add(img, '#ffd9b8', np.clip(rb - np.roll(np.roll(rb, 3, 0), 2, 1), 0, 1) * .8)
    # 飘着的东西：纸牌、怀表、茶杯、钥匙
    def rot(cx, cy, a, k): c, s = np.cos(a), np.sin(a); return lambda x, y: (cx + (x * c - y * s) * k, cy + (x * s + y * c) * k)
    def rr(w, h, rad): return [(np.sign(cx) * (w - rad) + rad * np.cos(t), np.sign(cy) * (h - rad) + rad * np.sin(t)) for cx, cy, t0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)) for t in np.radians(np.linspace(t0, t0 + 90, 8))]
    heart = bez((0, 14), (-26, -6), (-13, -24), (0, -10), (13, -24), (26, -6), (0, 14)); dia = [(0, -17), (12, 0), (0, 17), (-12, 0)]
    cards = [(846, 716, -.5, 1.5, heart, '#e23450', 0), (1304, 664, .42, 1.12, dia, '#e23450', .6), (1132, 846, .22, 2.0, heart, '#e23450', 0), (806, 412, .7, .74, dia, '#3a2a6b', 1), (1340, 372, -.35, .6, heart, '#e23450', 1.4), (1326, 902, -.75, 1.4, dia, '#3a2a6b', 0), (600, 560, .35, 1.2, heart, '#e23450', .5), (430, 770, -.4, 1.7, dia, '#3a2a6b', 0)]
    for x, y, a, k, pip, col, bl in cards:
        f = rot(x, y, a, k); m = mask(lambda D: D.poly([f(*p) for p in rr(31, 45, 5)])); pm = mask(lambda D: (D.poly([f(*p) for p in pip]), D.poly([f(p[0] * .3 - 23, p[1] * .3 - 36) for p in pip]), D.poly([f(-p[0] * .3 + 23, -p[1] * .3 + 36) for p in pip])))
        img = over(img, '#0a0b2a', blur(np.roll(np.roll(m, int(10 * k), 0), int(5 * k), 1), 9 * k) * .5)
        vx, vy = ox - x, oy - y; L = np.hypot(vx, vy); t = np.clip(((X - x) * vx + (Y - y) * vy) / L / (52 * k) * .5 + .5, 0, 1)
        if bl: m, pm = blur(m, bl), blur(pm, bl)
        img = img * (1 - m[..., None]) + ramp(t, [(0, '#b98fb4'), (.55, '#f6dcd2'), (1, '#fff8ea')]) * m[..., None]; img = over(img, col, pm * .95)
    wx, wy = 946, 884
    def watch(D): D.disc(wx, wy, 52); D.rect(wx - 6, wy - 68, wx + 6, wy - 48); D.disc(wx, wy - 74, 13); D.disc(wx, wy - 74, 8, 0)
    m = mask(watch); face_ = ball(wx, wy, 43)
    img = over(img, '#0a0b2a', blur(np.roll(m, 14, 0), 14) * .55)
    img = img * (1 - m[..., None]) + ramp(np.clip((Y - wy + 74) / 126, 0, 1), [(0, '#ffe6a6'), (.5, '#dc9a4a'), (1, '#8a4a3a')]) * m[..., None]
    img = img * (1 - face_[..., None]) + ramp(np.clip((Y - wy + 43) / 86, 0, 1), [(0, '#fffdf2'), (1, '#f1d2c4')]) * face_[..., None]
    img = over(img, '#2b2058', mask(lambda D: ([D.line([(wx + np.sin(t) * 34, wy - np.cos(t) * 34), (wx + np.sin(t) * 39, wy - np.cos(t) * 39)], 2.2) for t in np.radians(np.arange(0, 360, 30))], D.line([(wx, wy), (wx + 17, wy + 14)], 4), D.line([(wx, wy), (wx - 8, wy - 30)], 2.6), D.disc(wx, wy, 3.6))))
    ch = mask(lambda D: D.line(bez((wx, wy - 86), (wx + 30, wy - 130), (wx - 60, wy - 150), (wx - 30, wy - 186), (wx - 10, wy - 210), (wx + 26, wy - 204), (wx + 24, wy - 228)), 2.6)); img = over(img, '#f0b866', ch * .9)
    img = add(img, '#ffe9cf', stars(240, 33, 60, 980, 4, 1.4) * smooth(760, 160, d) * .6)
    return save(img, 'alice')


ALL = dict(yume=yume, rasho=rasho, ginga=ginga, neko=neko, oz=oz, alice=alice)
if __name__ == '__main__':
    for k in sys.argv[1:] or ALL: im = ALL[k](); print(k, im.size, os.path.getsize(os.path.join(here, k + '.webp')) // 1024, 'KB')
