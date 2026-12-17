"""Local climate-stress scoring functions (shared logic mirrored in server/scoring.js).

All scores are 0-100 heuristics for communication, built from published indicators.
They are not probabilities and not damage functions. The exact knots are deliberately
simple and piecewise-linear so anyone can audit them.
"""

def interp(x, knots):
    """Piecewise-linear interpolation with flat ends."""
    if x is None:
        return 0.0
    if x <= knots[0][0]:
        return float(knots[0][1])
    if x >= knots[-1][0]:
        return float(knots[-1][1])
    for (x0, y0), (x1, y1) in zip(knots, knots[1:]):
        if x <= x1:
            return float(y0 + (y1 - y0) * (x - x0) / (x1 - x0))
    return float(knots[-1][1])


def heat_score(hd35, hd40, tr, hi35=0.0, hi39=0.0, base_hd35=0.0):
    hd35 = max(0.0, hd35 or 0.0)
    hd40 = max(0.0, hd40 or 0.0)
    tr = max(0.0, tr or 0.0)
    hi35 = max(0.0, hi35 or 0.0)
    hi39 = max(0.0, hi39 or 0.0)
    s_hd35 = interp(hd35, [(0, 0), (1, 8), (5, 22), (15, 42), (30, 58), (60, 74), (120, 88), (200, 96), (300, 100)])
    s_hd40 = interp(hd40, [(0, 0), (1, 10), (5, 30), (15, 55), (30, 74), (60, 90), (120, 100)])
    s_tr = interp(tr, [(0, 0), (10, 10), (30, 22), (60, 38), (120, 58), (200, 78), (300, 95), (365, 100)])
    s_change = interp(max(0.0, hd35 - (base_hd35 or 0.0)), [(0, 0), (5, 15), (15, 35), (30, 55), (60, 78), (120, 95), (200, 100)])
    # "Feels like" heat: NWS heat-index days >=35 C and >=39 C (CCKP hi35 / hi39)
    s_hi35 = interp(hi35, [(0, 0), (5, 10), (15, 22), (30, 36), (60, 52), (100, 66), (150, 78), (220, 90), (300, 100)])
    s_hi39 = interp(hi39, [(0, 0), (1, 10), (5, 28), (15, 48), (30, 65), (60, 82), (100, 92), (150, 98), (220, 100)])
    return round(0.20 * s_hd35 + 0.15 * s_hd40 + 0.25 * s_hi35 + 0.20 * s_hi39 + 0.10 * s_tr + 0.10 * s_change, 2)


def dry_score(spei12, cdd, pr, base_pr):
    dryness = max(0.0, -(spei12 if spei12 is not None else 0.0))
    s_spei = interp(dryness, [(0, 0), (0.25, 8), (0.5, 20), (0.75, 35), (1.0, 50), (1.25, 65), (1.5, 78), (2.0, 92), (2.5, 100)])
    s_cdd = interp(max(0.0, cdd or 0.0), [(10, 0), (20, 5), (40, 15), (60, 27), (90, 42), (120, 56), (150, 68), (200, 82), (250, 92), (365, 100)])
    if base_pr and base_pr > 1.0 and pr is not None:
        precip_loss = max(0.0, (base_pr - pr) / base_pr * 100.0)
    else:
        precip_loss = 0.0
    s_pr = interp(precip_loss, [(0, 0), (5, 10), (10, 22), (20, 45), (30, 65), (40, 82), (50, 95), (60, 100)])
    return round(0.50 * s_spei + 0.25 * s_cdd + 0.25 * s_pr, 2)


def wet_score(rx5day, rx1day, base_rx5day):
    rx5 = max(0.0, rx5day or 0.0)
    rx1 = max(0.0, rx1day or 0.0)
    s_rx5 = interp(rx5, [(10, 0), (25, 6), (50, 15), (75, 24), (100, 33), (150, 48), (200, 62), (300, 78), (400, 88), (600, 97), (800, 100)])
    s_rx1 = interp(rx1, [(5, 0), (10, 5), (25, 15), (50, 30), (75, 42), (100, 52), (150, 68), (200, 80), (300, 93), (400, 100)])
    ratio = rx5 / max(base_rx5day or 0.0, 5.0)
    s_ratio = interp(ratio, [(1.0, 0), (1.05, 8), (1.1, 18), (1.2, 35), (1.35, 55), (1.5, 70), (1.75, 85), (2.0, 94), (2.5, 100)])
    # Don't let a doubling of trivial rainfall in a hyper-arid place dominate the score.
    s_ratio_eff = min(s_ratio, s_rx5 + 30.0)
    return round(0.45 * s_rx5 + 0.25 * s_rx1 + 0.30 * s_ratio_eff, 2)


def land_score(heat, dry, wet):
    """Map-safe composite (excludes basin water stress and coastal exposure).

    65% weighted average + 35% worst hazard, so a single severe threat is not diluted.
    """
    avg = 0.40 * heat + 0.35 * dry + 0.25 * wet
    return round(0.65 * avg + 0.35 * max(heat, dry, wet), 2)
