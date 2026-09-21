"""生成示例项目的相册演示图（SVG）。

这些图只用于演示「项目相册」新结构，风格与站点暖色主题一致。
运行：python scripts/gen-demo-covers.py
"""

import html
import os

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                   "public", "covers", "demo")

PROJECTS = {
    "1": ("青戈音乐小程序", "#e05c2a"),
    "2": ("Vue3 后台管理系统", "#7c5fae"),
    "3": ("SpringBoot 商城系统", "#2f9e63"),
    "4": ("Python 爬虫实战合集", "#2b8a95"),
    "5": ("Go 高并发聊天室", "#c98a1f"),
    "6": ("AI 问答助手", "#c0563c"),
    "7": ("个人博客 + 简历站", "#4f6d78"),
    "8": ("外卖点餐系统", "#9a6b3f"),
    "9": ("Api 工具集", "#b4553f"),
}

W, H = 800, 500
BG = "#f9f6f1"
SURFACE = "#ffffff"
LINE = "#e8e2d9"
INK = "#3d3730"
MUTED = "#9a9084"


def esc(s):
    return html.escape(s, quote=True)


def chrome(title, accent, inner):
    """浏览器窗口外壳 + 内部内容。"""
    p = []
    p.append(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" '
        f'viewBox="0 0 {W} {H}" role="img" aria-label="{esc(title)} 界面截图">'
    )
    p.append(
        f'<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
        f'<stop offset="0%" stop-color="{accent}" stop-opacity="0.16"/>'
        f'<stop offset="100%" stop-color="{accent}" stop-opacity="0.03"/>'
        f'</linearGradient></defs>'
    )
    p.append(f'<rect width="{W}" height="{H}" fill="{BG}"/>')
    p.append(f'<rect width="{W}" height="{H}" fill="url(#g)"/>')

    p.append(
        f'<rect x="40" y="36" width="{W-80}" height="{H-72}" rx="14" '
        f'fill="{SURFACE}" stroke="{LINE}"/>'
    )
    p.append(f'<path d="M54 76 h{W-108} v-26 a14 14 0 0 0 -14 -14 h-{W-108} a14 14 0 0 0 -14 14 z" fill="#f3efe8"/>')
    for i, c in enumerate(["#e8896b", "#e6c07a", "#8fc7a4"]):
        p.append(f'<circle cx="{66 + i * 20}" cy="56" r="6" fill="{c}"/>')
    p.append(
        f'<rect x="150" y="48" width="{W-320}" height="16" rx="8" '
        f'fill="{SURFACE}" stroke="{LINE}"/>'
    )
    p.append(
        f'<text x="{W/2}" y="60" font-family="system-ui,-apple-system,sans-serif" '
        f'font-size="11" fill="{MUTED}" text-anchor="middle">{esc(title)}</text>'
    )
    p.extend(inner)
    p.append('</svg>')
    return "\n".join(p)


def list_page(accent):
    top = 96
    p = []
    p.append(
        f'<rect x="64" y="{top}" width="150" height="{H - 72 - 40 - 24}" rx="10" '
        f'fill="#faf7f2" stroke="{LINE}"/>'
    )
    p.append(f'<rect x="80" y="{top+18}" width="80" height="12" rx="6" fill="{accent}" opacity="0.75"/>')
    for i in range(7):
        p.append(
            f'<rect x="80" y="{top+46+i*26}" width="{110 - (i % 3) * 22}" height="9" '
            f'rx="4.5" fill="{MUTED}" opacity="0.42"/>'
        )
    for r in range(2):
        for c in range(3):
            x = 232 + c * 172
            y = top + r * 172
            if y + 156 > H - 60:
                continue
            p.append(f'<rect x="{x}" y="{y}" width="156" height="156" rx="10" fill="{SURFACE}" stroke="{LINE}"/>')
            p.append(f'<rect x="{x}" y="{y}" width="156" height="72" rx="10" fill="{accent}" opacity="{0.20 if (r + c) % 2 == 0 else 0.12}"/>')
            p.append(f'<rect x="{x+12}" y="{y+84}" width="100" height="10" rx="5" fill="{INK}" opacity="0.72"/>')
            p.append(f'<rect x="{x+12}" y="{y+102}" width="130" height="8" rx="4" fill="{MUTED}" opacity="0.45"/>')
            p.append(f'<rect x="{x+12}" y="{y+118}" width="80" height="8" rx="4" fill="{MUTED}" opacity="0.32"/>')
            p.append(f'<rect x="{x+12}" y="{y+134}" width="44" height="12" rx="6" fill="{accent}" opacity="0.55"/>')
    return p


def detail_page(accent):
    top = 96
    p = []
    p.append(f'<rect x="64" y="{top}" width="404" height="252" rx="12" fill="{accent}" opacity="0.20"/>')
    p.append(f'<circle cx="266" cy="{top+126}" r="46" fill="{accent}" opacity="0.28"/>')
    p.append(f'<rect x="64" y="{top+268}" width="126" height="72" rx="8" fill="{accent}" opacity="0.16"/>')
    p.append(f'<rect x="202" y="{top+268}" width="126" height="72" rx="8" fill="{accent}" opacity="0.12"/>')
    p.append(f'<rect x="340" y="{top+268}" width="128" height="72" rx="8" fill="{accent}" opacity="0.10"/>')

    rx = 492
    p.append(f'<rect x="{rx}" y="{top}" width="244" height="16" rx="8" fill="{INK}" opacity="0.75"/>')
    p.append(f'<rect x="{rx}" y="{top+30}" width="200" height="10" rx="5" fill="{MUTED}" opacity="0.45"/>')
    p.append(f'<rect x="{rx}" y="{top+48}" width="170" height="10" rx="5" fill="{MUTED}" opacity="0.38"/>')
    for i in range(3):
        p.append(f'<rect x="{rx + i * 62}" y="{top+76}" width="52" height="20" rx="10" fill="{accent}" opacity="0.30"/>')
    p.append(f'<rect x="{rx}" y="{top+112}" width="244" height="40" rx="10" fill="{accent}" opacity="0.80"/>')
    p.append(f'<rect x="{rx}" y="{top+162}" width="244" height="40" rx="10" fill="{SURFACE}" stroke="{accent}"/>')
    p.append(f'<rect x="{rx}" y="{top+214}" width="244" height="86" rx="10" fill="#faf7f2" stroke="{LINE}"/>')
    p.append(f'<rect x="{rx+14}" y="{top+230}" width="90" height="9" rx="4.5" fill="{MUTED}" opacity="0.5"/>')
    p.append(f'<rect x="{rx+14}" y="{top+250}" width="200" height="8" rx="4" fill="{MUTED}" opacity="0.35"/>')
    p.append(f'<rect x="{rx+14}" y="{top+268}" width="160" height="8" rx="4" fill="{MUTED}" opacity="0.30"/>')
    return p


def dashboard_page(accent):
    top = 96
    p = []
    for i in range(4):
        x = 64 + i * 176
        p.append(f'<rect x="{x}" y="{top}" width="160" height="86" rx="10" fill="{SURFACE}" stroke="{LINE}"/>')
        p.append(f'<rect x="{x+14}" y="{top+16}" width="60" height="8" rx="4" fill="{MUTED}" opacity="0.45"/>')
        p.append(f'<rect x="{x+14}" y="{top+36}" width="72" height="18" rx="6" fill="{accent}" opacity="0.72"/>')
        p.append(f'<rect x="{x+14}" y="{top+62}" width="90" height="7" rx="3.5" fill="{MUTED}" opacity="0.32"/>')

    p.append(f'<rect x="64" y="{top+104}" width="{W-128}" height="150" rx="10" fill="{SURFACE}" stroke="{LINE}"/>')
    base = top + 104 + 128
    heights = [42, 66, 38, 84, 58, 96, 72, 50, 88, 62, 78, 46]
    bw = 30
    gap = (W - 128 - 48 - len(heights) * bw) / (len(heights) - 1)
    for i, hh in enumerate(heights):
        x = 64 + 24 + i * (bw + gap)
        p.append(f'<rect x="{x:.1f}" y="{base - hh}" width="{bw}" height="{hh}" rx="4" fill="{accent}" opacity="{0.35 + (hh / 96) * 0.5:.2f}"/>')
    p.append(f'<line x1="88" y1="{base}" x2="{W-88}" y2="{base}" stroke="{LINE}"/>')

    p.append(f'<rect x="64" y="{top+270}" width="{W-128}" height="70" rx="10" fill="{SURFACE}" stroke="{LINE}"/>')
    for i in range(3):
        y = top + 284 + i * 20
        p.append(f'<rect x="84" y="{y}" width="{190 - i * 26}" height="9" rx="4.5" fill="{MUTED}" opacity="0.45"/>')
        p.append(f'<rect x="{W-260}" y="{y}" width="60" height="9" rx="4.5" fill="{MUTED}" opacity="0.35"/>')
        p.append(f'<rect x="{W-176}" y="{y}" width="72" height="9" rx="4.5" fill="{accent}" opacity="0.45"/>')
    return p


def main():
    os.makedirs(OUT, exist_ok=True)
    builders = {1: list_page, 2: detail_page, 3: dashboard_page}
    count = 0
    for pid, (title, accent) in PROJECTS.items():
        for kind, build in builders.items():
            svg = chrome(title, accent, build(accent))
            with open(os.path.join(OUT, f"{pid}-{kind}.svg"), "w", encoding="utf-8") as f:
                f.write(svg)
            count += 1
    print(f"generated {count} svg files into {OUT}")


if __name__ == "__main__":
    main()
