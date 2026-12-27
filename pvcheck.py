"""Cross-check ShadeCrest against pvlib, offline.

Uniform cases use pvlib's whole-module Bishop solution. For shaded strings
the reference works at full-module voltage and divides by three afterwards.
The clamp is a modelling assumption shared by both calculations.
"""
import copy
import json
from math import isfinite
from pathlib import Path
import subprocess

import numpy as np
import pvlib
from pvlib import pvsystem as pv

ROOT = Path(__file__).resolve().parent
# Public example parameters and first six operating points from
# https://pvlib-python.readthedocs.io/en/v0.10.4/gallery/iv-modeling/plot_singlediode.html
PUBLIC = [(1000, 55), (800, 55), (600, 55), (400, 25), (400, 40), (400, 55)]
UNIFORM = PUBLIC + [(1000, 25), (1, -10), (1, 75), (1200, -10), (1200, 75)]
SHADED = [
    ([1000, 300, 900], 25, .5, [0, 700]),
    ([1000, 300, 900], 25, .5, [19, 21]),
    ([950, 950, 850, 820, 200, 200], 55, .4, [48, 72]),
    ([800, 0, 0, 400, 800, 600], 0, .2, [10, 45]),
    ([0, 1200, 300, 150, 800, 1100], 75, 1, [10.125, 10.126]),
    ([10, 20, 40, 80, 160, 320, 640, 1200], -10, .7, [0, 700]),
    ([1000, 1000, 1000, 300, 300, 300] * 4, 42, .55, [180, 300]),
    ([1, 500, 900], 40, .5, [500, 600]),
    ([0] * 23 + [1], -10, 1, [0, 700]),
]


def require(ok, reason):
    if not ok:
        raise AssertionError(reason)


def near(actual, target, reason, absolute=1e-6):
    require(type(actual) in (int, float) and isfinite(actual) and isfinite(target)
            and abs(actual-target) <= max(absolute, 1e-7 * abs(target)),
            (reason, actual, target))


def params(g, t):
    return pv.calcparams_desoto(np.float64(g), t, alpha_sc=.004539,
                                a_ref=2.6373, I_L_ref=5.114, I_o_ref=8.196e-10,
                                R_sh_ref=381.68, R_s=1.065)


def uniform(g, t, report):
    expected = pv.singlediode(*params(g, t), method='brentq')
    near(report['voc'], expected['v_oc'], 'Voc')
    near(report['isc'], expected['i_sc'], 'Isc')
    require(len(report['peaks']) == 1, 'uniform peak count')
    for point in [report['best'], report['within'], report['peaks'][0]]:
        near(point['i'], expected['i_mp'], 'Imp')
        near(point['v'], expected['v_mp'], 'Vmp')
        near(point['p'], expected['p_mp'], 'Pmp', 1e-4)
    return dict(irradiance=g, temperature=t,
                pvlib_W=round(float(expected['p_mp']), 8),
                planner_W=round(report['best']['p'], 8))


def replay(spec, report):
    # Solve for bypass current before evaluating reverse voltages. At G=0
    # the unshunted inverse need not exist beyond the clamp.
    panels = [params(g, spec['temperature']) for g in spec['irradiance']]
    drop = spec['drop']
    switch = np.array([pv.i_from_v(-3*drop, *args) for args in panels])
    require(np.all(np.isfinite(switch)) and np.all(switch > 0), 'switch current')

    def volts(currents):
        currents = np.asarray(currents)
        result = np.full((len(panels), len(currents)), -float(drop))
        for row, (args, bound) in enumerate(zip(panels, switch)):
            active = currents < bound
            if active.any():
                result[row, active] = pv.v_from_i(currents[active], *args) / 3
        require(np.all(np.isfinite(result)), 'section voltage')
        return result

    v0, vshort = volts([0, report['isc']]).sum(axis=0)
    near(report['voc'], v0, 'shaded Voc')
    near(0, vshort, 'short circuit')
    points = report['peaks']
    require(points and report['best']['p'] == max(p['p'] for p in points), 'global')
    lo, hi = spec['window']
    require((report['within'] is None) == (v0 < lo), 'window overlap')
    if report['within'] is not None:
        require(lo-1e-6 <= report['within']['v'] <= hi+1e-6, 'voltage limits')
    all_points = points + [report['best']] + ([report['within']] if report['within'] else [])
    ivals = np.array([v['i'] for v in all_points])
    require(np.all((ivals >= 0) & (ivals <= report['isc'] + 1e-8)), 'current range')
    parts = volts(ivals)
    residuals = []
    bypass_counts = []
    for j, point in enumerate(all_points):
        i = ivals[j]
        v = parts[:, j].sum()
        near(point['v'], v, 'string voltage')
        near(point['p'], i*v, 'string power', 1e-4 * min(1, abs(i)))
        clamped = i >= switch
        require(type(point['bypassed']) is int and point['bypassed'] == int(clamped.sum()),
                'bypass count')
        for k, args in enumerate(panels):
            if not clamped[k]:
                backward = pv.i_from_v(3 * parts[k, j], *args)
                residuals.append(abs(float(i-backward)))
                require(abs(i-backward) < 1e-7, 'active diode current residual')
        if j < len(points):
            bypass_counts.append(int(clamped.sum()))
    # A secondary lower bound, never treated as an exhaustive reference.
    grid = np.linspace(0, report['isc'], 4097)
    voltage = volts(grid).sum(axis=0)
    power = grid * voltage
    eps = 1e-4 * min(1, report['isc'])
    require(report['best']['p'] >= max(power) - eps, 'better sampled point')
    mask = (voltage >= lo) & (voltage <= hi)
    if mask.any():
        require(report['within']['p'] >= max(power[mask]) - eps, 'better window point')
    return dict(input=spec, peaks_W=[float(format(p['p'], '.10g')) for p in points],
                bypass_counts=bypass_counts,
                active_replays=len(residuals), abs_active_residual_below_A=1e-7)


def main():
    specs = [dict(irradiance=[g]*3, temperature=t, drop=.5, window=[0, 700])
             for g, t in UNIFORM]
    specs.extend(dict(irradiance=g, temperature=t, drop=d, window=w)
                 for g, t, d, w in SHADED)
    output = subprocess.run(['node', 'bridge.mjs'], input=json.dumps(specs), text=True,
                            cwd=ROOT, capture_output=True, check=True, timeout=30)
    reports = json.loads(output.stdout)
    require(len(reports) == len(specs), 'missing reports')
    uniform_rows = [uniform(g, t, reports[j]) for j, (g, t) in enumerate(UNIFORM)]
    shaded = list(zip(specs[len(UNIFORM):], reports[len(UNIFORM):], strict=True))
    shaded_rows = [replay(s, r) for s, r in shaded]
    require(any(max(row['bypass_counts']) > 0 for row in shaded_rows), 'no bypass')
    rejected = 0
    for s, r in shaded:
        for key in ('i', 'v', 'p', 'bypassed'):
            changed = copy.deepcopy(r)
            changed['peaks'][0][key] += 1 if key == 'bypassed' else .1
            try:
                replay(s, changed)
            except AssertionError:
                rejected += 1
            else:
                raise AssertionError(('missed corruption', key))
    print(json.dumps(dict(pvlib=pvlib.__version__, uniform=uniform_rows,
                          shaded=shaded_rows, corruptions_rejected=rejected),
                     allow_nan=False, sort_keys=True, indent=2))


if __name__ == '__main__':
    main()
