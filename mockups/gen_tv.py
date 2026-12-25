#!/usr/bin/env python3
"""Generates mockups/tv.html (static, no JS). Perspective maths done here."""
import random, sys

INK = '#1F2140'; PUR = '#6C4DF6'; YEL = '#FFC93C'; COR = '#FF6B6B'
MINT = '#2ED3A6'; SKY = '#4FB7FF'; CREAM = '#FFF8EC'
VX, VY = 960, 400          # vanishing point
FLOOR, CEIL = 680, -400    # world y of floor / ceiling (camera at 0)


def P(x, y, s):
    return (round(VX + x * s, 1), round(VY + y * s, 1))


def pts(lst):
    return ' '.join(f'{x},{y}' for x, y in lst)


def poly(lst, fill, stroke=None, sw=4, extra=''):
    st = f' stroke="{stroke}" stroke-width="{sw}" stroke-linejoin="round"' if stroke else ''
    return f'<polygon points="{pts(lst)}" fill="{fill}"{st} {extra}/>'


def line(a, b, stroke=INK, sw=5, extra=''):
    return f'<line x1="{a[0]}" y1="{a[1]}" x2="{b[0]}" y2="{b[1]}" stroke="{stroke}" stroke-width="{sw}" stroke-linecap="round" {extra}/>'


def T(x, y, txt, size, fill=INK, anchor='middle', extra=''):
    return f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill}" text-anchor="{anchor}" xml:space="preserve" {extra}>{txt}</text>'


def geo(start, end, r):
    out = []; s = start
    while s > end * 1.08:
        out.append(round(s, 4)); s *= r
    out.append(end)
    return out


STAR = 'M0,-100 L30.6,-42.1 L95.1,-30.9 L49.5,16.1 L58.8,80.9 L0,52 L-58.8,80.9 L-49.5,16.1 L-95.1,-30.9 L-30.6,-42.1 Z'

# ---------------------------------------------------------------- defs
def defs():
    pants = '#3A3D6B'
    return f'''
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<clipPath id="clipAv"><circle r="96"/></clipPath>

<!-- runner seen from behind; origin = feet centre, 420 tall -->
<g id="rb-body">
  <path d="M-62,-262 L-104,-190" stroke="{INK}" stroke-width="46" stroke-linecap="round" fill="none"/>
  <path d="M-62,-262 L-104,-190" stroke="var(--accent)" stroke-width="30" stroke-linecap="round" fill="none"/>
  <circle cx="-109" cy="-174" r="17" fill="var(--skin)" stroke="{INK}" stroke-width="7"/>
  <path d="M62,-262 L106,-232 L98,-282" stroke="{INK}" stroke-width="46" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <path d="M62,-262 L106,-232 L98,-282" stroke="var(--accent)" stroke-width="30" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <circle cx="97" cy="-298" r="17" fill="var(--skin)" stroke="{INK}" stroke-width="7"/>
  <rect x="-46" y="-152" width="40" height="72" rx="14" fill="{pants}" stroke="{INK}" stroke-width="7"/>
  <ellipse cx="-26" cy="-72" rx="27" ry="21" fill="{YEL}" stroke="{INK}" stroke-width="7"/>
  <path d="M-38,-72 H-14 M-36,-62 H-16" stroke="{INK}" stroke-width="4" stroke-linecap="round" opacity=".45"/>
  <rect x="6" y="-152" width="40" height="134" rx="14" fill="{pants}" stroke="{INK}" stroke-width="7"/>
  <rect x="-2" y="-32" width="56" height="32" rx="15" fill="#fff" stroke="{INK}" stroke-width="7"/>
  <rect x="-72" y="-300" width="144" height="172" rx="58" fill="var(--accent)" stroke="{INK}" stroke-width="8"/>
  <path d="M-58,-156 Q0,-146 58,-156" stroke="{INK}" stroke-width="7" stroke-linecap="round" fill="none" opacity=".28"/>
  <path d="M-50,-294 Q0,-218 50,-294 Z" fill="var(--accent)" stroke="{INK}" stroke-width="7" stroke-linejoin="round"/>
  <path d="M-50,-294 Q0,-218 50,-294 Z" fill="{INK}" opacity=".14"/>
  <circle cx="-62" cy="-346" r="13" fill="var(--skin)" stroke="{INK}" stroke-width="6"/>
  <circle cx="62" cy="-346" r="13" fill="var(--skin)" stroke="{INK}" stroke-width="6"/>
  <circle cx="0" cy="-350" r="62" fill="var(--skin)" stroke="{INK}" stroke-width="8"/>
</g>
<g id="aisha-back">
  <use href="#rb-body" style="--accent:{COR};--skin:#C98B5E"/>
  <circle cx="-46" cy="-404" r="25" fill="#3A2230" stroke="{INK}" stroke-width="7"/>
  <circle cx="46" cy="-404" r="25" fill="#3A2230" stroke="{INK}" stroke-width="7"/>
  <path d="M-62,-350 A62,62 0 0 1 62,-350 V-316 Q0,-286 -62,-316 Z" fill="#3A2230" stroke="{INK}" stroke-width="8" stroke-linejoin="round"/>
  <ellipse cx="-38" cy="-388" rx="13" ry="8" fill="{YEL}" stroke="{INK}" stroke-width="5" transform="rotate(-40 -38 -388)"/>
  <ellipse cx="38" cy="-388" rx="13" ry="8" fill="{YEL}" stroke="{INK}" stroke-width="5" transform="rotate(40 38 -388)"/>
</g>
<g id="zayn-back">
  <use href="#rb-body" style="--accent:{SKY};--skin:#D9A06C"/>
  <path d="M-24,-404 L-10,-436 L2,-410 L16,-434 L28,-402 Z" fill="#4A3020" stroke="{INK}" stroke-width="7" stroke-linejoin="round"/>
  <path d="M-62,-352 A62,62 0 0 1 62,-352 Q62,-328 40,-324 Q0,-314 -40,-324 Q-62,-328 -62,-352 Z" fill="#4A3020" stroke="{INK}" stroke-width="8" stroke-linejoin="round"/>
</g>

<!-- kid seen from the front, waving; origin = feet centre -->
<g id="kf-body">
  <path d="M-62,-262 L-100,-184" stroke="{INK}" stroke-width="46" stroke-linecap="round" fill="none"/>
  <path d="M-62,-262 L-100,-184" stroke="var(--accent)" stroke-width="30" stroke-linecap="round" fill="none"/>
  <circle cx="-104" cy="-168" r="17" fill="var(--skin)" stroke="{INK}" stroke-width="7"/>
  <path d="M62,-262 L112,-306" stroke="{INK}" stroke-width="46" stroke-linecap="round" fill="none"/>
  <path d="M62,-262 L112,-306" stroke="var(--accent)" stroke-width="30" stroke-linecap="round" fill="none"/>
  <circle cx="122" cy="-320" r="17" fill="var(--skin)" stroke="{INK}" stroke-width="7"/>
  <rect x="-46" y="-152" width="40" height="134" rx="14" fill="{pants}" stroke="{INK}" stroke-width="7"/>
  <rect x="6" y="-152" width="40" height="134" rx="14" fill="{pants}" stroke="{INK}" stroke-width="7"/>
  <rect x="-58" y="-32" width="56" height="32" rx="15" fill="#fff" stroke="{INK}" stroke-width="7"/>
  <rect x="2" y="-32" width="56" height="32" rx="15" fill="#fff" stroke="{INK}" stroke-width="7"/>
  <rect x="-72" y="-300" width="144" height="172" rx="58" fill="var(--accent)" stroke="{INK}" stroke-width="8"/>
  <rect x="-36" y="-210" width="72" height="40" rx="18" fill="{INK}" opacity=".16"/>
  <path d="M-14,-292 V-258 M14,-292 V-258" stroke="#fff" stroke-width="7" stroke-linecap="round"/>
  <circle cx="-62" cy="-346" r="13" fill="var(--skin)" stroke="{INK}" stroke-width="6"/>
  <circle cx="62" cy="-346" r="13" fill="var(--skin)" stroke="{INK}" stroke-width="6"/>
  <circle cx="0" cy="-350" r="62" fill="var(--skin)" stroke="{INK}" stroke-width="8"/>
  <circle cx="-22" cy="-344" r="8.5" fill="{INK}"/><circle cx="22" cy="-344" r="8.5" fill="{INK}"/>
  <circle cx="-19" cy="-347" r="3" fill="#fff"/><circle cx="25" cy="-347" r="3" fill="#fff"/>
  <circle cx="-40" cy="-326" r="10" fill="{COR}" opacity=".5"/><circle cx="40" cy="-326" r="10" fill="{COR}" opacity=".5"/>
  <path d="M-18,-322 Q0,-302 18,-322" stroke="{INK}" stroke-width="7" stroke-linecap="round" fill="none"/>
</g>
<g id="aisha-front">
  <circle cx="-46" cy="-404" r="25" fill="#3A2230" stroke="{INK}" stroke-width="7"/>
  <circle cx="46" cy="-404" r="25" fill="#3A2230" stroke="{INK}" stroke-width="7"/>
  <use href="#kf-body" style="--accent:{COR};--skin:#C98B5E"/>
  <path d="M-62,-352 A62,62 0 0 1 62,-352 Q0,-396 -62,-352 Z" fill="#3A2230" stroke="{INK}" stroke-width="8" stroke-linejoin="round"/>
  <ellipse cx="-38" cy="-390" rx="13" ry="8" fill="{YEL}" stroke="{INK}" stroke-width="5" transform="rotate(-40 -38 -390)"/>
  <ellipse cx="38" cy="-390" rx="13" ry="8" fill="{YEL}" stroke="{INK}" stroke-width="5" transform="rotate(40 38 -390)"/>
</g>
<g id="zayn-front">
  <use href="#kf-body" style="--accent:{SKY};--skin:#D9A06C"/>
  <path d="M-24,-404 L-10,-436 L2,-410 L16,-434 L28,-402 Z" fill="#4A3020" stroke="{INK}" stroke-width="7" stroke-linejoin="round"/>
  <path d="M-62,-352 A62,62 0 0 1 62,-352 Q44,-388 10,-378 Q-22,-398 -62,-352 Z" fill="#4A3020" stroke="{INK}" stroke-width="8" stroke-linejoin="round"/>
</g>

<!-- Grandpa, seen from behind, mid-jump; origin = where his feet would stand -->
<g id="grandpa-back">
  <path d="M-62,-262 L-114,-322" stroke="{INK}" stroke-width="46" stroke-linecap="round" fill="none"/>
  <path d="M-62,-262 L-114,-322" stroke="#9D8AFB" stroke-width="30" stroke-linecap="round" fill="none"/>
  <circle cx="-124" cy="-338" r="18" fill="#EDBE98" stroke="{INK}" stroke-width="7"/>
  <path d="M62,-262 L114,-322" stroke="{INK}" stroke-width="46" stroke-linecap="round" fill="none"/>
  <path d="M62,-262 L114,-322" stroke="#9D8AFB" stroke-width="30" stroke-linecap="round" fill="none"/>
  <circle cx="124" cy="-338" r="18" fill="#EDBE98" stroke="{INK}" stroke-width="7"/>
  <rect x="-52" y="-156" width="42" height="74" rx="14" fill="#8B6B4A" stroke="{INK}" stroke-width="7" transform="rotate(14 -31 -150)"/>
  <rect x="10" y="-156" width="42" height="74" rx="14" fill="#8B6B4A" stroke="{INK}" stroke-width="7" transform="rotate(-14 31 -150)"/>
  <g transform="rotate(-18 -48 -72)"><ellipse cx="-48" cy="-72" rx="31" ry="21" fill="{COR}" stroke="{INK}" stroke-width="7"/><path d="M-66,-72 H-30 M-48,-88 V-56" stroke="#fff" stroke-width="5" opacity=".8"/></g>
  <g transform="rotate(18 48 -72)"><ellipse cx="48" cy="-72" rx="31" ry="21" fill="{COR}" stroke="{INK}" stroke-width="7"/><path d="M30,-72 H66 M48,-88 V-56" stroke="#fff" stroke-width="5" opacity=".8"/></g>
  <rect x="-80" y="-300" width="160" height="176" rx="56" fill="#9D8AFB" stroke="{INK}" stroke-width="8"/>
  <path d="M-80,-170 H80" stroke="{INK}" stroke-width="6" opacity=".3"/>
  <path d="M-66,-150 V-132 M-40,-150 V-130 M-14,-150 V-128 M14,-150 V-128 M40,-150 V-130 M66,-150 V-132" stroke="{INK}" stroke-width="5" stroke-linecap="round" opacity=".3"/>
  <path d="M-40,-296 Q0,-270 40,-296 L34,-312 H-34 Z" fill="#fff" stroke="{INK}" stroke-width="7" stroke-linejoin="round"/>
  <circle cx="-64" cy="-348" r="16" fill="#EDBE98" stroke="{INK}" stroke-width="6"/>
  <circle cx="64" cy="-348" r="16" fill="#EDBE98" stroke="{INK}" stroke-width="6"/>
  <circle cx="0" cy="-352" r="62" fill="#EDBE98" stroke="{INK}" stroke-width="8"/>
  <path d="M-62,-356 Q-66,-296 0,-292 Q66,-296 62,-356 Q44,-330 0,-328 Q-44,-330 -62,-356 Z" fill="#E3E6EF" stroke="{INK}" stroke-width="8" stroke-linejoin="round"/>
  <path d="M-10,-412 q-6,-18 -18,-20 M4,-414 q0,-20 10,-26 M16,-410 q10,-14 22,-12" stroke="#C9CDDb" stroke-width="7" stroke-linecap="round" fill="none"/>
  <path d="M-10,-412 q-6,-18 -18,-20 M4,-414 q0,-20 10,-26 M16,-410 q10,-14 22,-12" stroke="{INK}" stroke-width="3" stroke-linecap="round" fill="none" opacity=".5"/>
  <path d="M-34,-386 Q-22,-398 -8,-394" stroke="#fff" stroke-width="8" stroke-linecap="round" fill="none" opacity=".6"/>
  <path d="M-80,-356 H-62 M62,-356 H80" stroke="{INK}" stroke-width="6" stroke-linecap="round"/>
</g>

<!-- Pip the star-bot; origin = centre, ~100 radius -->
<g id="pip">
  <line x1="0" y1="-96" x2="0" y2="-138" stroke="{INK}" stroke-width="9" stroke-linecap="round"/>
  <circle cx="0" cy="-146" r="15" fill="{MINT}" stroke="{INK}" stroke-width="7"/>
  <path d="{STAR}" fill="{INK}" stroke="{INK}" stroke-width="36" stroke-linejoin="round"/>
  <path d="{STAR}" fill="{YEL}" stroke="{YEL}" stroke-width="20" stroke-linejoin="round"/>
  <path d="M-52,-34 Q-30,-58 -4,-62" stroke="#fff" stroke-width="9" stroke-linecap="round" fill="none" opacity=".7"/>
  <circle cx="-24" cy="-10" r="11.5" fill="{INK}"/><circle cx="24" cy="-10" r="11.5" fill="{INK}"/>
  <circle cx="-20" cy="-14" r="4" fill="#fff"/><circle cx="28" cy="-14" r="4" fill="#fff"/>
  <circle cx="-46" cy="10" r="9" fill="{COR}" opacity=".65"/><circle cx="46" cy="10" r="9" fill="{COR}" opacity=".65"/>
  <path d="M-20,14 Q0,40 20,14 Z" fill="{INK}" stroke="{INK}" stroke-width="7" stroke-linejoin="round"/>
</g>
<g id="star">
  <path d="{STAR}" fill="{INK}" stroke="{INK}" stroke-width="44" stroke-linejoin="round"/>
  <path d="{STAR}" fill="{YEL}" stroke="{YEL}" stroke-width="14" stroke-linejoin="round"/>
</g>
<g id="star-off">
  <path d="{STAR}" fill="{INK}" stroke="{INK}" stroke-width="44" stroke-linejoin="round" opacity=".35"/>
  <path d="{STAR}" fill="#EFE6D4" stroke="#EFE6D4" stroke-width="14" stroke-linejoin="round"/>
</g>
<path id="heart" d="M50,90 C12,60 2,40 2,27 A24,24 0 0 1 50,22 A24,24 0 0 1 98,27 C98,40 88,60 50,90 Z"/>
<path id="arrow-up" d="M0,-42 L36,-2 L15,-2 L15,40 L-15,40 L-15,-2 L-36,-2 Z" fill="#fff" stroke="{INK}" stroke-width="7" stroke-linejoin="round"/>

<g id="tree">
  <rect x="-30" y="-320" width="60" height="320" rx="10" fill="#B5764A" stroke="{INK}" stroke-width="12"/>
  <circle cx="0" cy="-470" r="210" fill="#1FB58E" stroke="{INK}" stroke-width="12"/>
  <circle cx="-70" cy="-540" r="60" fill="#fff" opacity=".18"/>
</g>
<g id="slide">
  <rect x="-196" y="-430" width="26" height="430" fill="{YEL}" stroke="{INK}" stroke-width="10"/>
  <rect x="-66" y="-430" width="26" height="430" fill="{YEL}" stroke="{INK}" stroke-width="10"/>
  <path d="M-170,-90 H-66 M-170,-190 H-66 M-170,-290 H-66" stroke="{INK}" stroke-width="16" stroke-linecap="round"/>
  <path d="M-170,-90 H-66 M-170,-190 H-66 M-170,-290 H-66" stroke="{YEL}" stroke-width="6" stroke-linecap="round"/>
  <path d="M-40,-420 C110,-410 150,-70 330,-50" stroke="{INK}" stroke-width="96" stroke-linecap="round" fill="none"/>
  <path d="M-40,-420 C110,-410 150,-70 330,-50" stroke="{COR}" stroke-width="76" stroke-linecap="round" fill="none"/>
  <path d="M-30,-436 C100,-420 150,-100 320,-74" stroke="#fff" stroke-width="10" stroke-linecap="round" fill="none" opacity=".45"/>
  <rect x="-214" y="-456" width="192" height="36" rx="12" fill="{PUR}" stroke="{INK}" stroke-width="10"/>
  <rect x="-196" y="-580" width="18" height="124" fill="{YEL}" stroke="{INK}" stroke-width="8"/>
  <rect x="-58" y="-580" width="18" height="124" fill="{YEL}" stroke="{INK}" stroke-width="8"/>
  <path d="M-240,-570 L-118,-690 L4,-570 Z" fill="{SKY}" stroke="{INK}" stroke-width="12" stroke-linejoin="round"/>
</g>
<g id="swing">
  <path d="M-290,0 L-220,-620 L-150,0 M290,0 L220,-620 L150,0 M-220,-620 H220" stroke="{INK}" stroke-width="40" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <path d="M-290,0 L-220,-620 L-150,0 M290,0 L220,-620 L150,0 M-220,-620 H220" stroke="{PUR}" stroke-width="20" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <path d="M-100,-610 V-190 M-30,-610 V-190" stroke="{INK}" stroke-width="8"/>
  <rect x="-116" y="-196" width="102" height="30" rx="10" fill="{COR}" stroke="{INK}" stroke-width="10"/>
  <g transform="rotate(14 65 -610)">
    <path d="M30,-610 V-190 M100,-610 V-190" stroke="{INK}" stroke-width="8"/>
    <rect x="14" y="-196" width="102" height="30" rx="10" fill="{YEL}" stroke="{INK}" stroke-width="10"/>
  </g>
</g>
</defs></svg>'''


# ---------------------------------------------------------------- pieces
def use(id_, x, y, s=1, rot=0, extra=''):
    r = f' rotate({rot})' if rot else ''
    return f'<use href="#{id_}" transform="translate({x},{y}){r} scale({s})" {extra}/>'


def name_tag(name, x, y, color, size=40, tfill='#fff'):
    w = 62 + int(len(name) * size * 0.62)
    h = int(size * 1.45)
    return (f'<g><path d="M{x-16},{y+h/2-4} L{x},{y+h/2+18} L{x+16},{y+h/2-4} Z" fill="{color}" stroke="{INK}" stroke-width="6" stroke-linejoin="round"/>'
            f'<rect x="{x-w/2}" y="{y-h/2}" width="{w}" height="{h}" rx="{h/2}" fill="{color}" stroke="{INK}" stroke-width="6"/>'
            f'<rect x="{x-12}" y="{y+h/2-9}" width="24" height="7" fill="{color}"/>'
            + T(x, y + size * 0.35, name, size, tfill) + '</g>')


def runner(kid, x, feet=1000, s=0.88, ring=None):
    o = []
    if ring:
        o.append(f'<ellipse cx="{x}" cy="{feet+2}" rx="150" ry="36" fill="{ring}" opacity=".35"/>'
                 f'<ellipse cx="{x}" cy="{feet+2}" rx="150" ry="36" fill="none" stroke="#fff" stroke-width="8" stroke-dasharray="26 16"/>')
    o.append(f'<ellipse cx="{x}" cy="{feet+4}" rx="{100*s}" ry="{20*s}" fill="{INK}" opacity=".22"/>')
    o.append(use(f'{kid}-back', x, feet, s))
    name, col = ('Aisha', COR) if kid == 'aisha' else ('Zayn', SKY)
    o.append(name_tag(name, x, feet - 440 * s - 36, col))
    return ''.join(o)


def avatar(kid, x, y, r):
    col = '#FFD3D3' if kid == 'aisha' else '#CDEBFF'
    return (f'<g transform="translate({x},{y}) scale({r/100})"><circle r="100" fill="{col}"/>'
            f'<g clip-path="url(#clipAv)"><use href="#{kid}-front" transform="translate(0,372)"/></g>'
            f'<circle r="100" fill="none" stroke="{INK}" stroke-width="9"/></g>')


def panel(x, y, w, h, fill=CREAM, rx=48, sw=8, shadow=12):
    return (f'<rect x="{x}" y="{y+shadow}" width="{w}" height="{h}" rx="{rx}" fill="{INK}" opacity=".28"/>'
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" stroke="{INK}" stroke-width="{sw}"/>')


def pill(x, y, w, h, fill, txt, size, tfill='#fff', sw=6):
    return (f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{h/2}" fill="{fill}" stroke="{INK}" stroke-width="{sw}"/>'
            + T(x + w / 2, y + h / 2 + size * 0.35, txt, size, tfill))


def hud(progress=4, total=10, hearts=2, stars=(7, 6), diff=(2, 1), xslot=False):
    o = []
    # level + progress chip (top-left)
    o.append(panel(30, 28, 410, 122, rx=36, sw=6, shadow=8))
    o.append(T(58, 80, 'LEVEL 2', 38, PUR, 'start'))
    o.append(T(412, 80, f'{progress} / {total}', 38, INK, 'end'))
    o.append(f'<rect x="56" y="98" width="358" height="30" rx="15" fill="#E7DFCF" stroke="{INK}" stroke-width="5"/>')
    o.append(f'<rect x="56" y="98" width="{358*progress/total:.0f}" height="30" rx="15" fill="{MINT}" stroke="{INK}" stroke-width="5"/>')
    # hearts chip (top-right)
    o.append(panel(1612, 28, 278, 104, rx=52, sw=6, shadow=8))
    for i in range(3):
        fill, op = (COR, 1) if i < hearts else ('#E7DFCF', 1)
        o.append(f'<use href="#heart" transform="translate({1638+i*80},{44}) scale(.74)" fill="{fill}" stroke="{INK}" stroke-width="9" stroke-linejoin="round" opacity="{op}"/>')
        if xslot and i == hearts:
            hx, hy = 1638 + i * 80 + 37, 44 + 35
            o.append(f'<path d="M{hx-24},{hy-24} L{hx+24},{hy+24} M{hx+24},{hy-24} L{hx-24},{hy+24}" stroke="{INK}" stroke-width="24" stroke-linecap="round"/>'
                     f'<path d="M{hx-24},{hy-24} L{hx+24},{hy+24} M{hx+24},{hy-24} L{hx-24},{hy+24}" stroke="{COR}" stroke-width="12" stroke-linecap="round"/>')
    # per-kid star counters (bottom corners)
    for (x, name, col, n, dl) in ((36, 'Aisha', COR, stars[0], diff[0]), (1460, 'Zayn', SKY, stars[1], diff[1])):
        o.append(panel(x, 950, 424, 96, rx=48, sw=6, shadow=8))
        o.append(f'<circle cx="{x+50}" cy="998" r="30" fill="{col}" stroke="{INK}" stroke-width="5"/>')
        o.append(T(x + 50, 1011, name[0], 36, '#fff'))
        o.append(T(x + 92, 1012, name, 40, INK, 'start'))
        o.append(use('star', x + 244, 999, 0.2))
        o.append(T(x + 276, 1013, str(n), 42, INK, 'start'))
        o.append(diff_dots(x + 354, 998, dl, 9, 24))
    return ''.join(o)


def diff_dots(x, y, level, r=8, gap=22):
    return ''.join(f'<circle cx="{x+i*gap}" cy="{y}" r="{r}" fill="{PUR if i < level else "#E7DFCF"}" stroke="{INK}" stroke-width="4"/>' for i in range(3))


def tick(x, y, r=26):
    return (f'<circle cx="{x}" cy="{y}" r="{r}" fill="{MINT}" stroke="{INK}" stroke-width="6"/>'
            f'<path d="M{x-r*.45},{y} L{x-r*.1},{y+r*.36} L{x+r*.48},{y-r*.34}" fill="none" stroke="#fff" stroke-width="{r*.3:.1f}" stroke-linecap="round" stroke-linejoin="round"/>')


def arrow_badge(x, y, direction='up', fill=MINT, r=64):
    rot = 0 if direction == 'up' else 180
    return (f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}" stroke="{INK}" stroke-width="8"/>'
            f'<use href="#arrow-up" transform="translate({x},{y}) rotate({rot}) scale({r/64})"/>')


# ---------------------------------------------------------------- environments
def corridor(far=0.16):
    o = []
    o.append(f'<rect width="1920" height="1080" fill="#FFF1D6"/>')
    # ceiling
    o.append(poly([(0, 0), (1920, 0), P(960, CEIL, far), P(-960, CEIL, far)], '#FFFDF6'))
    for a, b in ((1.0, 0.78), (0.58, 0.46), (0.35, 0.28), (0.215, 0.18)):
        o.append(poly([P(-150, CEIL, a), P(150, CEIL, a), P(150, CEIL, b), P(-150, CEIL, b)], '#FFF0A0', INK, 3))
    # side walls
    for sd in (-1, 1):
        o.append(poly([P(sd*960, CEIL, 1.4), P(sd*960, CEIL, far), P(sd*960, FLOOR, far), P(sd*960, FLOOR, 1.4)], '#FFEFD0'))
        # stripe above lockers
        o.append(poly([P(sd*960, -300, 1.4), P(sd*960, -300, far), P(sd*960, -262, far), P(sd*960, -262, 1.4)], COR))
    S = geo(1.4, far, 0.78)
    cols = [SKY, MINT, YEL]
    for i in range(len(S) - 1):
        a, b = S[i], S[i + 1]
        for sd in (-1, 1):
            c = cols[i % 3]
            o.append(poly([P(sd*960, -262, a), P(sd*960, -262, b), P(sd*960, 640, b), P(sd*960, 640, a)], c, INK, max(2, 5 * a)))
            sa, sb = a - (a - b) * 0.25, a - (a - b) * 0.75
            for vy in (-200, -165, -130):
                o.append(line(P(sd*960, vy, sa), P(sd*960, vy, sb), INK, max(1.5, 5 * a), 'opacity=".45"'))
            hx = a - (a - b) * 0.78
            o.append(line(P(sd*960, 150, hx), P(sd*960, 215, hx), INK, max(2, 9 * a)))
        # (handles sit on the far side of each locker door)
    for sd in (-1, 1):
        o.append(poly([P(sd*960, 640, 1.4), P(sd*960, 640, far), P(sd*960, FLOOR, far), P(sd*960, FLOOR, 1.4)], '#3A3D6B'))
    # floor bands
    F = geo(1.4, far, 0.8)
    for i in range(len(F) - 1):
        a, b = F[i], F[i + 1]
        o.append(poly([P(-960, FLOOR, a), P(960, FLOOR, a), P(960, FLOOR, b), P(-960, FLOOR, b)], '#E9E2FF' if i % 2 else '#D9CEFF'))
    for lx in (-320, 320):
        o.append(line(P(lx, FLOOR, far), P(lx, FLOOR, 1.4), '#fff', 9))
    # back wall
    x0, y0 = P(-960, CEIL, far); x1, y1 = P(960, FLOOR, far)
    o.append(f'<rect x="{x0}" y="{y0}" width="{x1-x0}" height="{y1-y0}" fill="#FFE0A6" stroke="{INK}" stroke-width="4"/>')
    dx0, dy0 = P(-300, -40, far); dx1, dy1 = P(300, FLOOR, far)
    o.append(f'<rect x="{dx0}" y="{dy0}" width="{dx1-dx0}" height="{dy1-dy0}" rx="6" fill="{PUR}" stroke="{INK}" stroke-width="4"/>')
    o.append(line((960, dy0), (960, dy1), INK, 3))
    o.append(f'<rect x="{dx0+12}" y="{dy0+12}" width="26" height="34" rx="4" fill="#CDEBFF" stroke="{INK}" stroke-width="3"/>')
    o.append(f'<rect x="{dx1-38}" y="{dy0+12}" width="26" height="34" rx="4" fill="#CDEBFF" stroke="{INK}" stroke-width="3"/>')
    # structural edges
    for sd in (-1, 1):
        o.append(line(P(sd*960, FLOOR, far), P(sd*960, FLOOR, 1.4), INK, 6))
        o.append(line(P(sd*960, CEIL, far), P(sd*960, CEIL, 1.4), INK, 5))
    return ''.join(o)


def playground(lane_tint=False):
    o = []
    o.append('<rect width="1920" height="1080" fill="#BFE8FF"/>')
    o.append('<rect y="250" width="1920" height="150" fill="#D6F1FF"/>')
    o.append(f'<circle cx="236" cy="278" r="74" fill="{YEL}" stroke="{INK}" stroke-width="7"/>')
    for cx, cy, k in ((1690, 268, 1.0), (560, 318, 0.7), (1240, 330, 0.55)):
        o.append(f'<g transform="translate({cx},{cy}) scale({k})"><path d="M-110,30 a44,44 0 0 1 20,-84 a62,62 0 0 1 116,-16 a50,50 0 0 1 74,100 Z" fill="#fff" stroke="{INK}" stroke-width="7" stroke-linejoin="round"/></g>')
    o.append(f'<ellipse cx="380" cy="420" rx="560" ry="92" fill="#22B58C" stroke="{INK}" stroke-width="5"/>')
    o.append(f'<ellipse cx="1560" cy="430" rx="640" ry="112" fill="#22B58C" stroke="{INK}" stroke-width="5"/>')
    o.append(f'<rect y="400" width="1920" height="680" fill="{MINT}"/>')
    G = geo(1.4, 0.02, 0.72)
    for i in range(0, len(G) - 1, 2):
        a, b = G[i], G[i + 1]
        o.append(f'<rect y="{VY+FLOOR*b:.1f}" width="1920" height="{FLOOR*(a-b):.1f}" fill="#4BDDB6"/>')
    o.append(line((0, 400), (1920, 400), INK, 5))
    # far trees
    for x, s in ((-1500, 0.13), (1300, 0.16), (-1300, 0.2), (1700, 0.24), (-1900, 0.3), (2100, 0.34)):
        px, py = P(x, FLOOR, s)
        o.append(use('tree', px, py, s))
    # path
    W = 760
    Fp = geo(1.4, 0.012, 0.8)
    for i in range(len(Fp) - 1):
        a, b = Fp[i], Fp[i + 1]
        o.append(poly([P(-W, FLOOR, a), P(W, FLOOR, a), P(W, FLOOR, b), P(-W, FLOOR, b)], '#FFE7B5' if i % 2 else '#FFD98C'))
    if lane_tint:
        for (xa, xb, c) in ((-W, -253, COR), (-253, 253, YEL), (253, W, SKY)):
            o.append(poly([P(xa, FLOOR, 1.4), P(xb, FLOOR, 1.4), P(xb, FLOOR, 0.5), P(xa, FLOOR, 0.5)], c, None, 0, 'opacity=".42"'))
    for lx in (-253, 253):
        o.append(line(P(lx, FLOOR, 0.012), P(lx, FLOOR, 1.4), '#fff', 9))
    for sd in (-1, 1):
        o.append(line(P(sd*W, FLOOR, 0.012), P(sd*W, FLOOR, 1.4), INK, 6))
    # flowers
    random.seed(7)
    for _ in range(26):
        s = random.uniform(0.3, 1.25); sd = random.choice((-1, 1))
        x = sd * random.uniform(900, 1700)
        px, py = P(x, FLOOR, s)
        if 0 < px < 1920 and py < 1070:
            c = random.choice((COR, YEL, '#fff', PUR))
            o.append(f'<circle cx="{px}" cy="{py}" r="{9*s:.1f}" fill="{c}" stroke="{INK}" stroke-width="{3*s:.1f}"/>')
    # near props
    px, py = P(-1480, FLOOR, 0.5); o.append(use('slide', px, py, 0.5))
    px, py = P(1500, FLOOR, 0.5); o.append(use('swing', px, py, 0.5))
    return ''.join(o)


# ---------------------------------------------------------------- frames
def f_home():
    o = [f'<rect width="1920" height="1080" fill="{PUR}"/>']
    o.append('<circle cx="1780" cy="80" r="330" fill="#7B5FFA"/><circle cx="90" cy="1090" r="380" fill="#5E40E6"/>'
             '<circle cx="1020" cy="1000" r="120" fill="#7B5FFA"/>')
    random.seed(3)
    for _ in range(14):
        x, y = random.randint(60, 1860), random.randint(40, 1040)
        if 1120 < x < 1820 and 120 < y < 840: continue
        if x < 1120 and 250 < y < 800: continue
        o.append(use('star', x, y, random.uniform(.08, .16), random.randint(-20, 20), 'opacity=".55"'))
    # logo
    o.append(use('pip', 150, 138, 0.62, -8))
    o.append(f'<text x="240" y="170" font-size="96" text-anchor="start"><tspan fill="#fff">Run</tspan><tspan fill="{YEL}">Play</tspan></text>')
    # copy
    o.append(T(120, 380, 'Scan with your phone', 88, '#fff', 'start'))
    o.append(T(120, 486, 'to set up a run', 88, YEL, 'start'))
    o.append(T(120, 578, 'or type this code in the RunPlay app', 44, '#E4DCFF', 'start', 'font-weight="700"'))
    for i, d in enumerate('4827'):
        x = 120 + i * 168
        o.append(panel(x, 620, 144, 170, rx=32, sw=8, shadow=12))
        o.append(T(x + 72, 750, d, 124, INK))
    # QR card
    o.append(panel(1160, 130, 640, 720, fill='#fff', rx=56, sw=9, shadow=16))
    n, m = 25, 21.6
    qx, qy = 1210, 172
    random.seed(11)
    cells = []
    def finder(r, c):
        return (r < 8 and c < 8) or (r < 8 and c >= n - 8) or (r >= n - 8 and c < 8)
    for r in range(n):
        for c in range(n):
            if finder(r, c): continue
            if random.random() < 0.48:
                cells.append(f'M{qx+c*m:.1f},{qy+r*m:.1f}h{m}v{m}h-{m}z')
    o.append(f'<path d="{"".join(cells)}" fill="{INK}"/>')
    for (r, c) in ((0, 0), (0, n - 7), (n - 7, 0)):
        x, y = qx + c * m, qy + r * m
        o.append(f'<rect x="{x:.1f}" y="{y:.1f}" width="{7*m:.1f}" height="{7*m:.1f}" rx="14" fill="{INK}"/>'
                 f'<rect x="{x+m:.1f}" y="{y+m:.1f}" width="{5*m:.1f}" height="{5*m:.1f}" rx="8" fill="#fff"/>'
                 f'<rect x="{x+2*m:.1f}" y="{y+2*m:.1f}" width="{3*m:.1f}" height="{3*m:.1f}" rx="6" fill="{PUR}"/>')
    # logo knock-out in QR centre
    cx, cy = qx + n * m / 2, qy + n * m / 2
    o.append(f'<circle cx="{cx}" cy="{cy}" r="66" fill="#fff"/>')
    o.append(use('pip', cx, cy + 8, 0.42))
    o.append(T(1480, 800, '📱  Point your camera here', 44, INK, 'middle'))
    # kid profiles
    o.append(T(120, 880, 'PLAYERS', 34, '#E4DCFF', 'start', 'letter-spacing="4"'))
    for i, (kid, name, col) in enumerate((('aisha', 'Aisha', COR), ('zayn', 'Zayn', SKY))):
        x = 120 + i * 420
        o.append(f'<rect x="{x}" y="{904+10}" width="380" height="136" rx="68" fill="{INK}" opacity=".3"/>')
        o.append(f'<rect x="{x}" y="904" width="380" height="136" rx="68" fill="{CREAM}" stroke="{INK}" stroke-width="8"/>')
        o.append(avatar(kid, x + 72, 972, 56))
        o.append(T(x + 146, 992, name, 60, INK, 'start'))
    o.append(f'<rect x="1160" y="928" width="640" height="88" rx="44" fill="#5236D6" stroke="{INK}" stroke-width="6"/>')
    o.append(f'<circle cx="1212" cy="972" r="14" fill="{MINT}" stroke="{INK}" stroke-width="5"/>')
    o.append(T(1242, 986, 'Living Room TV · waiting for phone', 33, '#fff', 'start', 'font-weight="700"'))
    return ''.join(o)


def f_ready():
    o = ['<rect width="1920" height="1080" fill="#BFE8FF"/>']
    o.append('<rect y="560" width="1920" height="320" fill="#D6F1FF"/>')
    o.append(f'<circle cx="200" cy="190" r="90" fill="{YEL}" stroke="{INK}" stroke-width="8"/>')
    for cx, cy, k in ((1690, 190, 1.1), (300, 560, 0.8), (1560, 610, 0.7)):
        o.append(f'<g transform="translate({cx},{cy}) scale({k})"><path d="M-110,30 a44,44 0 0 1 20,-84 a62,62 0 0 1 116,-16 a50,50 0 0 1 74,100 Z" fill="#fff" stroke="{INK}" stroke-width="7" stroke-linejoin="round"/></g>')
    o.append(f'<ellipse cx="300" cy="900" rx="700" ry="130" fill="#22B58C" stroke="{INK}" stroke-width="6"/>')
    o.append(f'<ellipse cx="1650" cy="900" rx="700" ry="150" fill="#22B58C" stroke="{INK}" stroke-width="6"/>')
    o.append(f'<rect y="880" width="1920" height="200" fill="{MINT}"/>')
    o.append(line((0, 880), (1920, 880), INK, 6))
    # header
    o.append(pill(650, 44, 620, 84, CREAM, '📱  New run from Mum’s phone', 40, INK))
    o.append(T(960, 268, 'Playground Run', 136, INK))
    o.append(pill(470, 316, 520, 96, MINT, '🔢  Counting to 10', 50, INK, 7))
    o.append(pill(1030, 316, 420, 96, YEL, '⏱  3 min', 50, INK, 7))
    # countdown
    cx, cy, r = 960, 716, 176
    o.append(f'<circle cx="{cx}" cy="{cy+14}" r="{r+22}" fill="{INK}" opacity=".25"/>')
    o.append(f'<circle cx="{cx}" cy="{cy}" r="{r+22}" fill="#fff" stroke="{INK}" stroke-width="9"/>')
    circ = 2 * 3.14159 * (r + 2)
    o.append(f'<circle cx="{cx}" cy="{cy}" r="{r+2}" fill="none" stroke="{PUR}" stroke-width="22" stroke-linecap="round" stroke-dasharray="{circ*0.7:.0f} {circ:.0f}" transform="rotate(-90 {cx} {cy})"/>')
    o.append(f'<circle cx="{cx}" cy="{cy}" r="{r-20}" fill="{YEL}" stroke="{INK}" stroke-width="8"/>')
    o.append(T(cx, cy + 96, '3', 280, INK))
    o.append(T(960, 492, 'GET READY!', 62, PUR, 'middle', 'letter-spacing="3"'))
    for (x, d, rr, op) in ((1226, '2', 54, .85), (1344, '1', 42, .55)):
        o.append(f'<g opacity="{op}"><circle cx="{x}" cy="{cy}" r="{rr}" fill="{CREAM}" stroke="{INK}" stroke-width="7"/>' + T(x, cy + rr * .42, d, rr * 1.2, INK) + '</g>')
    o.append(use('pip', 690, 700, 0.8, -10))
    # kids
    for kid, name, col, x, dl in (('aisha', 'Aisha', COR, 318, 2), ('zayn', 'Zayn', SKY, 1622, 1)):
        o.append(f'<ellipse cx="{x}" cy="1006" rx="130" ry="24" fill="{INK}" opacity=".22"/>')
        o.append(use(f'{kid}-front', x, 1000, 1.12))
        ty = 1000 - 440 * 1.12 - 102
        o.append(name_tag(name, x, ty, col, 54))
        lab = 'Medium' if dl == 2 else 'Easy'
        w = 246 if dl == 2 else 200
        o.append(f'<rect x="{x-w/2}" y="{ty+42}" width="{w}" height="50" rx="25" fill="{CREAM}" stroke="{INK}" stroke-width="5"/>')
        o.append(diff_dots(x - w/2 + 28, ty + 67, dl, 8, 21))
        o.append(T(x - w/2 + 90, ty + 79, lab, 32, INK, 'start'))
    return ''.join(o)


def f_command():
    o = [corridor()]
    # hurdle further down the corridor, fully visible between the two runners
    s = 0.3
    xl, fy = P(-900, FLOOR, s); xr, _ = P(900, FLOOR, s)
    top = fy - 160 * s
    o.append(f'<ellipse cx="960" cy="{fy+3}" rx="{(xr-xl)/2}" ry="7" fill="{INK}" opacity=".18"/>')
    for x in (xl + 8, xr - 8):
        o.append(f'<rect x="{x-7}" y="{top-4}" width="14" height="{fy-top+4}" rx="4" fill="{PUR}" stroke="{INK}" stroke-width="5"/>')
        o.append(f'<rect x="{x-20}" y="{fy-6}" width="40" height="11" rx="5" fill="{PUR}" stroke="{INK}" stroke-width="5"/>')
    n = 12; w = (xr - xl - 6) / n
    o.append(f'<rect x="{xl}" y="{top}" width="{xr-xl}" height="26" rx="9" fill="#fff" stroke="{INK}" stroke-width="6"/>')
    for i in range(0, n, 2):
        o.append(f'<rect x="{xl+i*w+3:.1f}" y="{top+3}" width="{w:.1f}" height="20" rx="{5 if i==0 else 0}" fill="{COR}"/>')
    o.append(f'<rect x="{xl}" y="{top}" width="{xr-xl}" height="26" rx="9" fill="none" stroke="{INK}" stroke-width="6"/>')
    # speed chevrons on floor
    for sc in (0.66, 0.78):
        (ax, ay) = P(-70, FLOOR, sc); (bx, by) = P(0, FLOOR, sc - 0.05); (cx, cy) = P(70, FLOOR, sc)
        o.append(f'<polyline points="{ax},{ay} {bx},{by} {cx},{cy}" fill="none" stroke="#fff" stroke-width="{14*sc:.0f}" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>')
    o.append(runner('aisha', 590)); o.append(runner('zayn', 1330))
    # banner
    o.append(panel(560, 66, 800, 184))
    o.append(pill(810, 30, 300, 68, PUR, 'PIP SAYS', 40))
    o.append(arrow_badge(700, 164, 'up'))
    o.append(T(1030, 216, 'JUMP!', 136, INK))
    o.append(use('pip', 1388, 150, 0.72, 12))
    o.append(hud(4, 10, 3, (7, 6)))
    return ''.join(o)


def f_named():
    o = [playground()]
    s = 0.36
    xl, fy = P(290, FLOOR, s); xr, _ = P(730, FLOOR, s)
    by = VY + (FLOOR - 360) * s
    o.append(f'<ellipse cx="{(xl+xr)/2}" cy="{fy+3}" rx="{(xr-xl)/2+10}" ry="8" fill="{INK}" opacity=".2"/>')
    for x in (xl, xr):
        o.append(f'<rect x="{x-8}" y="{by-8}" width="16" height="{fy-by+8}" rx="5" fill="{PUR}" stroke="{INK}" stroke-width="5"/>')
        o.append(f'<rect x="{x-20}" y="{fy-7}" width="40" height="12" rx="6" fill="{PUR}" stroke="{INK}" stroke-width="5"/>')
    n = 6; w = (xr - xl + 24) / n
    o.append(f'<rect x="{xl-12}" y="{by-14}" width="{xr-xl+24}" height="30" rx="10" fill="#fff" stroke="{INK}" stroke-width="6"/>')
    for i in range(0, n, 2):
        o.append(f'<rect x="{xl-12+i*w+3:.1f}" y="{by-11}" width="{w:.1f}" height="24" rx="{5 if i==0 else 0}" fill="{YEL}"/>')
    o.append(f'<rect x="{xl-12}" y="{by-14}" width="{xr-xl+24}" height="30" rx="10" fill="none" stroke="{INK}" stroke-width="6"/>')
    # dangling flags to read as "go under"
    for i in range(5):
        fx = xl + 14 + i * (xr - xl - 28) / 4
        o.append(f'<path d="M{fx-9},{by+16} h18 l-9,20 z" fill="{[COR,MINT,SKY,COR,MINT][i]}" stroke="{INK}" stroke-width="3" stroke-linejoin="round"/>')
    o.append(runner('aisha', 590)); o.append(runner('zayn', 1330, ring=SKY))
    # banner (Zayn's colour)
    o.append(panel(500, 66, 920, 184, fill='#E3F4FF'))
    o.append(pill(810, 30, 300, 68, PUR, 'PIP SAYS', 40))
    o.append(avatar('zayn', 596, 158, 66))
    o.append(arrow_badge(1326, 158, 'down', SKY, 60))
    o.append(f'<text x="960" y="204" font-size="88" text-anchor="middle"><tspan fill="#1B84D6">ZAYN,</tspan><tspan fill="{INK}"> DUCK!</tspan></text>')
    o.append(use('pip', 1452, 78, 0.5, 14))
    o.append(hud(6, 10, 3, (9, 8)))
    return ''.join(o)


def f_doors(mode='apples'):
    o = [corridor()]
    s = 0.5
    # lane tints on floor in front of the doors
    for (xa, xb, c) in ((-960, -320, COR), (-320, 320, YEL), (320, 960, SKY)):
        o.append(poly([P(xa, FLOOR, 1.4), P(xb, FLOOR, 1.4), P(xb, FLOOR, s), P(xa, FLOOR, s)], c, None, 0, 'opacity=".42"'))
    for lx in (-320, 320):
        o.append(line(P(lx, FLOOR, s), P(lx, FLOOR, 1.4), '#fff', 9))
    x0, y0 = P(-960, CEIL, s); x1, y1 = P(960, FLOOR, s)
    o.append(f'<rect x="{x0}" y="{y0}" width="{x1-x0}" height="{y1-y0}" fill="#B9A8FF" stroke="{INK}" stroke-width="7"/>')
    # brick hints
    for (bx, by) in ((520, 250), (1330, 262), (806, 258), (1110, 246)):
        o.append(f'<rect x="{bx}" y="{by}" width="54" height="20" rx="6" fill="#A592FA"/>')
    doors = ((640, COR, 2, 'A'), (960, YEL, 3, 'B'), (1280, SKY, 4, 'M'))
    for cx, col, n, letter in doors:
        hw = 132; top = 432
        d = f'M{cx-hw},{y1} V{top} A{hw},{hw} 0 0 1 {cx+hw},{top} V{y1} Z'
        o.append(f'<path d="{d}" fill="{CREAM}" stroke="{INK}" stroke-width="30" stroke-linejoin="round"/>')
        o.append(f'<path d="{d}" fill="{CREAM}" stroke="{col}" stroke-width="16" stroke-linejoin="round"/>')
        # doorway opening (lower part) – shows light beyond
        o.append(f'<path d="M{cx-hw+26},{y1} V{590} Q{cx},{560} {cx+hw-26},{590} V{y1} Z" fill="#FFE9A8" stroke="{INK}" stroke-width="5" stroke-linejoin="round"/>')
        o.append(f'<path d="M{cx-60},{y1} L{cx-34},{612} H{cx+34} L{cx+60},{y1} Z" fill="#fff" opacity=".6"/>')
        if mode == 'letters':
            o.append(T(cx, 506, letter, 176, PUR, 'middle', f'stroke="{INK}" stroke-width="12" paint-order="stroke" stroke-linejoin="round"'))
            continue
        E = 70
        if n == 2: pos = ((-40, 470), (40, 470))
        elif n == 3: pos = ((0, 418), (-44, 500), (44, 500))
        else: pos = ((-42, 420), (42, 420), (-42, 502), (42, 502))
        for dx, dy in pos:
            o.append(T(cx + dx, dy + 24, '🍎', E))
    o.append(line((x0, y1), (x1, y1), INK, 7))
    # floor arrows
    for wx, col in ((-640, COR), (0, YEL), (640, SKY)):
        ax, ay = P(wx, FLOOR, 0.64)
        o.append(f'<use href="#arrow-up" transform="translate({ax},{ay}) scale(1.1,.5)" opacity=".9"/>')
    if mode == 'letters':
        o.append(runner('aisha', 590)); o.append(runner('zayn', 1330, ring=SKY))
        o.append(panel(474, 62, 1100, 186, fill='#E3F4FF'))
        o.append(pill(884, 26, 280, 68, PUR, 'PIP DICE', 40))
        o.append(f'<text x="1094" y="162" font-size="64" text-anchor="middle"><tspan fill="#1B84D6">Zayn,</tspan><tspan fill="{INK}"> ¡corre a la letra </tspan><tspan fill="{PUR}">B</tspan><tspan fill="{INK}">!</tspan></text>')
        o.append(T(1094, 220, 'Run to the letter B', 40, INK, 'middle', 'font-weight="700" opacity=".6"'))
        o.append(use('pip', 566, 160, 0.74, -10))
        o.append(hud(3, 8, 3, (5, 4)))
        return ''.join(o)
    o.append(runner('aisha', 590)); o.append(runner('zayn', 1330))
    # prompt
    o.append(panel(474, 34, 1006, 200))
    o.append(T(1016, 104, 'Run through the door with', 54, INK, 'middle', 'font-weight="800"'))
    o.append(f'<rect x="786" y="124" width="460" height="92" rx="46" fill="{YEL}" stroke="{INK}" stroke-width="7"/>')
    o.append(T(1016, 200, '3 apples!', 84, INK))
    o.append(use('pip', 566, 140, 0.74, -10))
    o.append(hud(7, 10, 3, (11, 10)))
    return ''.join(o)


def hallway(far=0.16):
    o = ['<rect width="1920" height="1080" fill="#BFEBDD"/>']
    o.append(poly([(0, 0), (1920, 0), P(960, CEIL, far), P(-960, CEIL, far)], '#FFFDF6'))
    for a, b in ((0.8, 0.62), (0.3, 0.24)):
        o.append(poly([P(-150, CEIL, a), P(150, CEIL, a), P(150, CEIL, b), P(-150, CEIL, b)], '#FFF0A0', INK, 3))
    def wallq(sd, a, b, y0, y1, fill, sw=None):
        return poly([P(sd*960, y0, a), P(sd*960, y0, b), P(sd*960, y1, b), P(sd*960, y1, a)], fill, INK if sw else None, sw or 0)
    for sd in (-1, 1):
        o.append(wallq(sd, 1.4, far, CEIL, FLOOR, '#BFEBDD'))
        o.append(wallq(sd, 1.4, far, 250, 640, CREAM))
        o.append(line(P(sd*960, 250, far), P(sd*960, 250, 1.4), INK, 5))
        o.append(wallq(sd, 1.4, far, 640, FLOOR, '#B5764A'))
    feats = {-1: (('f', 1.08, .82, YEL), ('d', .7, .55, COR), ('f', .47, .38, SKY), ('d', .33, .265, PUR), ('f', .235, .195, COR)),
             1: (('d', 1.02, .79, PUR), ('f', .68, .54, COR), ('d', .46, .37, SKY), ('f', .32, .26, YEL), ('d', .23, .19, COR))}
    for sd, lst in feats.items():
        for kind, a, b, c in lst:
            if kind == 'f':
                o.append(wallq(sd, a, b, -250, 60, '#fff', max(2, 6*a)))
                ia, ib = a - (a-b)*.14, b + (a-b)*.14
                o.append(wallq(sd, ia, ib, -215, 25, c, max(1.5, 4*a)))
                mx = (ia + ib) / 2
                cx, cy = P(sd*960, -95, mx)
                o.append(f'<ellipse cx="{cx}" cy="{cy}" rx="{(ia-ib)*960*0.22:.1f}" ry="{70*mx:.1f}" fill="#fff" opacity=".7"/>')
            else:
                o.append(wallq(sd, a, b, -200, 640, c, max(2, 6*a)))
                ia, ib = a - (a-b)*.18, b + (a-b)*.18
                o.append(wallq(sd, ia, ib, -150, 150, c, max(1.5, 4*a)))
                o.append(wallq(sd, ia, ib, 220, 580, c, max(1.5, 4*a)))
                kx, ky = P(sd*960, 190, b + (a-b)*.16)
                o.append(f'<circle cx="{kx}" cy="{ky}" r="{16*a:.1f}" fill="{YEL}" stroke="{INK}" stroke-width="{max(1.5,5*a):.1f}"/>')
    F = geo(1.4, far, 0.8)
    for i in range(len(F) - 1):
        a, b = F[i], F[i + 1]
        o.append(poly([P(-960, FLOOR, a), P(960, FLOOR, a), P(960, FLOOR, b), P(-960, FLOOR, b)], '#F6C592' if i % 2 else '#EDB57C'))
    # rug runner
    o.append(poly([P(-640, FLOOR, 1.4), P(640, FLOOR, 1.4), P(640, FLOOR, far), P(-640, FLOOR, far)], '#A794FF', INK, 5))
    for lx in (-570, 570):
        o.append(line(P(lx, FLOOR, far), P(lx, FLOOR, 1.4), YEL, 8))
    for lx in (-200, 200):
        o.append(line(P(lx, FLOOR, far), P(lx, FLOOR, 1.4), '#fff', 7, 'opacity=".8"'))
    x0, y0 = P(-960, CEIL, far); x1, y1 = P(960, FLOOR, far)
    o.append(f'<rect x="{x0}" y="{y0}" width="{x1-x0}" height="{y1-y0}" fill="#FFE0A6" stroke="{INK}" stroke-width="4"/>')
    o.append(f'<rect x="900" y="364" width="120" height="84" rx="8" fill="#BFE8FF" stroke="{INK}" stroke-width="5"/>')
    o.append(f'<path d="M960,364 V448 M900,406 H1020" stroke="{INK}" stroke-width="4"/>')
    o.append(f'<circle cx="990" cy="386" r="10" fill="{YEL}"/>')
    for sd in (-1, 1):
        o.append(line(P(sd*960, FLOOR, far), P(sd*960, FLOOR, 1.4), INK, 6))
        o.append(line(P(sd*960, CEIL, far), P(sd*960, CEIL, 1.4), INK, 5))
    return ''.join(o)


def f_bilingual():
    o = [hallway()]
    s = 0.36
    xl, fy = P(-740, FLOOR, s); xr, _ = P(-310, FLOOR, s)
    top = fy - 150 * s
    # low obstacle in Aisha's lane: a row of cushions
    o.append(f'<ellipse cx="{(xl+xr)/2}" cy="{fy+3}" rx="{(xr-xl)/2+8}" ry="8" fill="{INK}" opacity=".2"/>')
    w = (xr - xl) / 3
    for i, c in enumerate((COR, YEL, MINT)):
        o.append(f'<rect x="{xl+i*w:.1f}" y="{top}" width="{w:.1f}" height="{fy-top}" rx="16" fill="{c}" stroke="{INK}" stroke-width="6"/>')
        o.append(f'<circle cx="{xl+i*w+w/2:.1f}" cy="{(top+fy)/2}" r="6" fill="{INK}" opacity=".5"/>')
    for sc in (0.6, 0.72):
        (ax, ay) = P(-610, FLOOR, sc); (bx, by) = P(-550, FLOOR, sc - 0.05); (cx, cy) = P(-490, FLOOR, sc)
        o.append(f'<polyline points="{ax},{ay} {bx},{by} {cx},{cy}" fill="none" stroke="#fff" stroke-width="{14*sc:.0f}" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>')
    o.append(runner('aisha', 590, ring=COR)); o.append(runner('zayn', 1330))
    o.append(panel(500, 66, 920, 236, fill='#FFECEC'))
    o.append(pill(710, 30, 500, 68, PUR, 'PIP SAYS · PIP DICE', 40))
    o.append(avatar('aisha', 592, 184, 64))
    o.append(arrow_badge(1336, 184, 'up', MINT, 58))
    o.append(f'<text x="976" y="182" font-size="80" text-anchor="middle"><tspan fill="#E04545">AISHA,</tspan><tspan fill="{INK}"> JUMP!</tspan></text>')
    o.append(T(960, 270, '¡SALTA!', 76, PUR))
    o.append(use('pip', 1452, 78, 0.5, 14))
    o.append(hud(5, 10, 3, (8, 7)))
    return ''.join(o)


def f_naming():
    o = [playground(lane_tint=True)]
    s = 0.5
    fy = VY + FLOOR * s
    items = ((-507, COR, '🐱'), (0, YEL, '⚽'), (507, SKY, '🍌'))
    for wx, col, em in items:
        cx, _ = P(wx, FLOOR, s)
        o.append(f'<ellipse cx="{cx}" cy="{fy+4}" rx="60" ry="10" fill="{INK}" opacity=".2"/>')
        o.append(f'<rect x="{cx-11}" y="500" width="22" height="{fy-500}" rx="6" fill="{PUR}" stroke="{INK}" stroke-width="6"/>')
        o.append(f'<rect x="{cx-116}" y="{290+12}" width="232" height="232" rx="44" fill="{INK}" opacity=".25"/>')
        o.append(f'<rect x="{cx-116}" y="290" width="232" height="232" rx="44" fill="{CREAM}" stroke="{INK}" stroke-width="22"/>')
        o.append(f'<rect x="{cx-116}" y="290" width="232" height="232" rx="44" fill="{CREAM}" stroke="{col}" stroke-width="10"/>')
        o.append(T(cx, 458, em, 150))
    for wx in (-507, 0, 507):
        ax, ay = P(wx, FLOOR, 0.66)
        o.append(f'<use href="#arrow-up" transform="translate({ax},{ay}) scale(1.1,.5)" opacity=".9"/>')
    o.append(runner('aisha', 590)); o.append(runner('zayn', 1330))
    o.append(panel(474, 34, 1006, 200))
    o.append(T(1016, 104, 'Step to the', 54, INK, 'middle', 'font-weight="800"'))
    o.append(f'<rect x="776" y="122" width="480" height="96" rx="48" fill="{YEL}" stroke="{INK}" stroke-width="7"/>')
    o.append(T(1016, 202, 'BANANA!', 90, INK))
    o.append(use('pip', 566, 140, 0.74, -10))
    o.append(hud(8, 10, 3, (13, 12)))
    return ''.join(o)


def f_results():
    o = [f'<rect width="1920" height="1080" fill="{CREAM}"/>']
    o.append(f'<circle cx="960" cy="-260" r="620" fill="#FFE9A8"/>')
    random.seed(21)
    cols = [PUR, YEL, COR, MINT, SKY]
    for _ in range(70):
        x, y = random.randint(20, 1900), random.randint(10, 1070)
        if 130 < x < 830 and 250 < y < 920: continue
        if 480 < x < 1440 and 880 < y < 1010: continue
        if 1090 < x < 1790 and 250 < y < 920: continue
        if 560 < x < 1360 and 60 < y < 250: continue
        if 800 < x < 1120 and 380 < y < 820: continue
        if 330 < x < 1590 and y > 985: continue
        c = random.choice(cols); r = random.randint(0, 180)
        if random.random() < .5:
            o.append(f'<rect x="{x}" y="{y}" width="30" height="14" rx="5" fill="{c}" stroke="{INK}" stroke-width="3" transform="rotate({r} {x} {y})"/>')
        else:
            o.append(f'<circle cx="{x}" cy="{y}" r="10" fill="{c}" stroke="{INK}" stroke-width="3"/>')
    o.append(T(960, 206, 'Great run!', 168, PUR, 'middle', f'stroke="{INK}" stroke-width="14" letter-spacing="6" paint-order="stroke" stroke-linejoin="round"'))
    # Pip celebrating
    o.append(f'<path d="M830,470 L790,410 M1090,470 L1130,410 M960,400 V340 M880,420 L856,366 M1040,420 L1064,366" stroke="{COR}" stroke-width="12" stroke-linecap="round"/>')
    o.append(use('pip', 960, 580, 1.15, 8))
    o.append(pill(830, 720, 260, 76, PUR, 'Woo-hoo!', 44))
    kids = (('aisha', 'Aisha', COR, 150, 5, 14, 12, 9, 0.94), ('zayn', 'Zayn', SKY, 1110, 4, 12, 10, 11, 0.86))
    for kid, name, col, x, nst, stars, jumps, ducks, en in kids:
        y = 270
        o.append(panel(x, y, 660, 616, fill='#fff', rx=56, sw=9, shadow=16))
        o.append(f'<path d="M{x+56},{y} H{x+604} a56,56 0 0 1 56,56 V{y+190} H{x} V{y+56} a56,56 0 0 1 56,-56 Z" fill="{col}"/>')
        o.append(f'<rect x="{x}" y="{y}" width="660" height="616" rx="56" fill="none" stroke="{INK}" stroke-width="9"/>')
        o.append(line((x + 4, y + 190), (x + 656, y + 190), INK, 7))
        o.append(avatar(kid, x + 116, y + 98, 76))
        o.append(T(x + 220, y + 106, name, 92, '#fff', 'start', f'stroke="{INK}" stroke-width="9" paint-order="stroke" stroke-linejoin="round"'))
        o.append(T(x + 222, y + 162, 'Super runner!', 40, INK, 'start', 'font-weight="800"'))
        # stars
        for i in range(5):
            o.append(use('star' if i < nst else 'star-off', x + 72 + i * 70, y + 258, 0.27))
        o.append(T(x + 620, y + 280, f'{stars} stars', 50, INK, 'end'))
        # jumps / ducks
        for j, (label, direction, c2) in enumerate(((f'{jumps} jumps', 'up', MINT), (f'{ducks} ducks', 'down', YEL))):
            bx = x + 34 + j * 300
            o.append(f'<rect x="{bx}" y="{y+322}" width="292" height="112" rx="36" fill="{CREAM}" stroke="{INK}" stroke-width="6"/>')
            o.append(arrow_badge(bx + 52, y + 378, direction, c2, 32))
            o.append(T(bx + 92, y + 392, label, 38, INK, 'start'))
        # energy
        o.append(T(x + 44, y + 500, '⚡ Energy', 50, INK, 'start'))
        o.append(T(x + 616, y + 500, 'Full of beans!' if en > .9 else 'Zoomy!', 40, PUR, 'end'))
        o.append(f'<rect x="{x+40}" y="{y+526}" width="580" height="60" rx="30" fill="#EFE6D4" stroke="{INK}" stroke-width="7"/>')
        o.append(f'<rect x="{x+40}" y="{y+526}" width="{580*en:.0f}" height="60" rx="30" fill="{MINT}" stroke="{INK}" stroke-width="7"/>')
        o.append(f'<rect x="{x+62}" y="{y+540}" width="{580*en-60:.0f}" height="12" rx="6" fill="#fff" opacity=".5"/>')
    # compact third result: Grandpa
    o.append(panel(520, 910, 880, 84, fill=YEL, rx=42, sw=8, shadow=10))
    o.append(f'<circle cx="578" cy="952" r="28" fill="{CREAM}" stroke="{INK}" stroke-width="6"/>')
    o.append(T(578, 966, 'G', 38, INK))
    o.append(T(624, 968, 'Grandpa', 46, INK, 'start'))
    o.append(use('star', 880, 951, 0.2))
    o.append(T(912, 968, '5 stars', 46, INK, 'start'))
    o.append(T(1368, 968, '1 oops!', 46, '#C23A3A', 'end'))
    o.append(f'<circle cx="836" cy="952" r="5" fill="{INK}" opacity=".5"/><circle cx="1128" cy="952" r="5" fill="{INK}" opacity=".5"/>')
    o.append(T(960, 1044, 'Play again? Ask a grown-up to send a new run from the phone', 40, INK, 'middle', 'font-weight="700" opacity=".75"'))
    return ''.join(o)


def f_grandpa():
    o = [hallway()]
    # kids stay on the ground
    o.append(runner('aisha', 590)); o.append(runner('zayn', 1330))
    o.append(tick(718, 584)); o.append(tick(1446, 584))
    # Grandpa mid-air in the centre lane
    gx, gs, lift, ground = 960, 0.86, 96, 930
    o.append(f'<ellipse cx="{gx}" cy="{ground+2}" rx="66" ry="12" fill="{INK}" opacity=".2"/>')
    o.append(f'<path d="M{gx-64},{ground-26} v-30 M{gx},{ground-18} v-36 M{gx+64},{ground-26} v-30" stroke="#fff" stroke-width="10" stroke-linecap="round" opacity=".9"/>')
    o.append(use('grandpa-back', gx, ground - lift, gs))
    ty = ground - lift - 440 * gs - 40
    o.append(name_tag('Grandpa', gx, ty, YEL, 40, INK))
    # speech bubble
    bx, by = 1196, ty - 8
    o.append(f'<path d="M{bx-70},{by+30} L{bx-112},{by+78} L{bx-30},{by+40} Z" fill="#fff" stroke="{INK}" stroke-width="6" stroke-linejoin="round"/>')
    o.append(f'<rect x="{bx-106}" y="{by-46}" width="212" height="92" rx="46" fill="#fff" stroke="{INK}" stroke-width="6"/>')
    o.append(f'<path d="M{bx-66},{by+36} L{bx-100},{by+68} L{bx-34},{by+40} Z" fill="#fff"/>')
    o.append(T(bx, by + 18, 'Oops!', 52, COR))
    # muted trick banner: no "Pip says" tab
    o.append(panel(560, 50, 800, 170, fill='#ECECF2'))
    o.append(f'<circle cx="700" cy="135" r="58" fill="#C9CBD8" stroke="{INK}" stroke-width="8" opacity=".75"/>')
    o.append('<use href="#arrow-up" transform="translate(700,135) scale(.9)" opacity=".6"/>')
    o.append(T(1030, 184, 'JUMP!', 130, '#A3A6BA'))
    o.append(pill(800, 192, 400, 66, CREAM, 'Pip didn’t say…', 38, INK))
    o.append(use('pip', 1392, 140, 0.72, 12))
    o.append(hud(6, 10, 2, (9, 8), xslot=True))
    px = 712
    o.append(panel(px, 950, 496, 96, fill=CREAM, rx=48, sw=6, shadow=8))
    o.append(f'<circle cx="{px+50}" cy="998" r="30" fill="{YEL}" stroke="{INK}" stroke-width="5"/>')
    o.append(T(px + 50, 1011, 'G', 36, INK))
    o.append(T(px + 92, 1012, 'Grandpa', 40, INK, 'start'))
    o.append(use('star', px + 318, 999, 0.2))
    o.append(T(px + 350, 1013, '5', 42, INK, 'start'))
    o.append(diff_dots(px + 416, 998, 3, 9, 24))
    return ''.join(o)


FRAMES = [
    ('Home / pair screen', 'Idle state. QR + 4-digit code pair the parent’s iPhone; kid profiles shown.', f_home),
    ('Ready screen', 'A run has arrived from the phone. Both runners, 3-2-1 countdown.', f_ready),
    ('Gameplay: command', 'School corridor. “Pip says JUMP!” for both kids, low hurdle approaching.', f_command),
    ('Gameplay: named command', 'Playground skin. Per-kid command: “Zayn, duck!” with a high bar in his lane.', f_named),
    ('Learning question: three doors', 'Counting. Three doors with 2, 3 and 4 apples; kids run to a lane.', f_doors),
    ('Object naming question', 'Three lanes, three pictures. “Step to the BANANA!”', f_naming),
    ('Results', 'Kid-friendly results: stars, jumps, ducks and an energy bar. No calories on TV.', f_results),
    ('Bilingual command', 'Per-kid language: English, Español or both. Pip says each call-out in both.', f_bilingual),
    ('Letters question in Spanish', 'Per-kid lessons: Zayn is on letters and set to Español only, so his prompt is in Spanish.', lambda: f_doors('letters')),
    ('Grandpa joins (trick call)', 'Grown-ups can join too — as a funny character, or playing along with their own score. Trick calls: only move when Pip says.', f_grandpa),
]

CSS = '''
:root{--s:.17;color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:#2a2b30;color:#e9e9ee;font-family:ui-rounded,"SF Pro Rounded","Nunito",system-ui,sans-serif}
header{padding:28px 24px 8px;text-align:center}
header h1{margin:0;font-size:28px;font-weight:900;letter-spacing:.2px}
header h1 b{color:#FFC93C}
header p{margin:8px auto 0;max-width:820px;font-size:15px;line-height:1.45;color:#b9bac4;font-weight:600}
.grid{display:flex;flex-wrap:wrap;justify-content:center;gap:34px 30px;padding:24px 16px 56px;margin:0 auto;
  max-width:calc(2*(1920px*var(--s) + 24px) + 30px + 32px)}
figure{margin:0;width:calc(1920px*var(--s) + 24px)}
.tv{padding:12px;background:#0c0c10;border-radius:16px;box-shadow:0 0 0 1px #45464f,0 18px 40px rgba(0,0,0,.45)}
.frame{width:calc(1920px*var(--s));height:calc(1080px*var(--s));overflow:hidden;border-radius:5px;background:#000}
.screen{width:1920px;height:1080px;transform:scale(var(--s));transform-origin:0 0}
.screen svg{display:block}
.screen text{font-family:ui-rounded,"SF Pro Rounded","Nunito",system-ui,sans-serif;font-weight:900}
.stand{width:22%;height:7px;margin:0 auto;background:#0c0c10;border-radius:0 0 8px 8px;box-shadow:0 1px 0 #45464f}
figcaption{display:flex;gap:12px;align-items:flex-start;padding:14px 4px 0}
figcaption .n{flex:none;width:34px;height:34px;border-radius:50%;background:#6C4DF6;color:#fff;font-weight:900;
  font-size:17px;display:flex;align-items:center;justify-content:center}
figcaption .t{font-weight:900;font-size:17px;line-height:1.25;color:#fff}
figcaption .d{font-weight:600;font-size:13.5px;line-height:1.4;color:#a9aab5;margin-top:2px}
@media (min-width:440px){:root{--s:.2}}
@media (min-width:600px){:root{--s:.28}}
@media (min-width:800px){:root{--s:.38}}
@media (min-width:1000px){:root{--s:.48}}
@media (min-width:1180px){:root{--s:.27}}
@media (min-width:1400px){:root{--s:.33}}
@media (min-width:1700px){:root{--s:.41}}
@media (min-width:2000px){:root{--s:.48}}
@media (min-width:2400px){:root{--s:.58}}
'''


def build():
    figs = []
    for i, (title, desc, fn) in enumerate(FRAMES, 1):
        figs.append(f'''
<figure>
  <div class="tv"><div class="frame"><div class="screen">
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080" role="img" aria-label="{title}">
{fn()}
</svg>
  </div></div></div><div class="stand"></div>
  <figcaption><span class="n">{i}</span><span><div class="t">{title}</div><div class="d">{desc}</div></span></figcaption>
</figure>''')
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>RunPlay – TV app mockups</title>
<style>{CSS}</style>
</head>
<body>
{defs()}
<header>
  <h1>Run<b>Play</b> · TV app mockups</h1>
  <p>Ten static 16:9 screens for the Samsung TV app, drawn at 1920×1080 and scaled down. Placeholder names: host “Pip”, kids “Aisha” (coral) and “Zayn” (sky blue). The run plays by itself like a video; the kids copy the moves.</p>
</header>
<main class="grid">{''.join(figs)}
</main>
</body>
</html>
'''


if __name__ == '__main__':
    out = sys.argv[1]
    open(out, 'w', encoding='utf-8').write(build())
    print('wrote', out)
