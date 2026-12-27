"""Independent De Soto and bypass benchmark using SciPy, without planner arithmetic."""
from copy import deepcopy
import json
import math
from pathlib import Path
from random import Random
import subprocess

import numpy as np
from scipy.optimize import brentq, minimize_scalar
from scipy.special import wrightomega

SEED = 824571
LEVELS = [1, 33, 70, 99, 100]


def require(ok, msg):
    if not ok:
        raise AssertionError(msg)


def fixtures():
    def case(g, t=25, d=.5, window=(0, 700)):
        return dict(irradiance=g, temperature=t, drop=d, window=list(window))

    # The six effective-irradiance and cell-temperature pairs from pvlib's gallery.
    for g, t in [(1000, 55), (800, 55), (600, 55), (400, 25), (400, 40), (400, 55)]:
        yield case([g]*3, t)
    yield case([1000, 1000, 1000])
    yield case([0]*24)
    yield case([0, 1, 0], -10, 1)
    yield case([1] + [0]*23, 75, 1)
    yield case([1] + [0]*23, -10, 1)
    yield case([1000, 200]*5, 31, .3)
    yield case([1200]*24, -10, .2, (450.123, 450.124))
    yield case([1200]*24, 75, 1, (0, .001))
    yield case([1099+i for i in range(24)], 60.001, .55)
    yield case([50, 51, 52, 53, 54], 69, .5, (650, 700))
    rng = Random(SEED)
    for k in range(144):
        n = rng.randint(1, 24)
        temps = rng.randint(-10000, 75000)/1000
        drop = rng.randint(200, 1000)/1000
        choices = [0, 1, 1200, 600, 300, 100, 1000]
        g = [rng.choice(choices) if k % 3 == 0 else rng.randint(1, 1200) for _ in range(n)]
        low = rng.randint(0, 21000*n)
        window = [(0, 700), (low/1000, low/1000+.001), (0, (low+1)/1000),
                  (low/1000, 700), (low/1000, low/1000+8)][k % 5]
        yield case(g, temps, drop, tuple(round(x, 3) for x in window))


def reference(spec):
    """Solve both directions algebraically via omega(z) = W(exp(z))."""
    g, mult = np.unique(spec['irradiance'], return_counts=True)
    if not g[-1]:
        return dict(voc=0., isc=0., peaks=[], best=None, within=None, coverage=[[] for _ in LEVELS], ceiling=0.)
    t = spec['temperature'] + 273.15
    drop = spec['drop']
    a = (2.6373/3)*(t/298.15)
    rs = 1.065/3
    io = 8.196e-10 * (t/298.15)**3 * math.exp(
        (1.121/8.617333262145e-5)*(1/298.15-(1-.0002677*(t-298.15))/t))
    light = g * ((5.114 + .004539*(t-298.15))/1000)
    conductance = g * (3/381680)
    # Inversion at terminal voltage -drop yields all bypass currents.
    divisor = 1 + rs*conductance
    base = (light + io + drop*conductance)/divisor
    switch = base - a/rs * wrightomega(np.log(io*rs/(a*divisor)) + (rs*base-drop)/a)
    dark = g == 0
    # Dummy finite Rsh for unused entries. The zero-light limit is explicit below.
    rsh = 1 / np.where(dark, 1, conductance)
    log_scale = np.log(io*rsh/a)

    def curve(i, active=None):
        if active is None:
            active = switch > i
        x = (light + io - i)*rsh
        omega = wrightomega(log_scale + x/a)
        volts = x - a*omega - rs*i
        slopes = -rs - rsh/(1+omega)
        if dark[0] and active[0]:
            volts[0] = a*math.log1p(-i/io)-rs*i
            slopes[0] = -rs - a/(io-i)
        v = mult @ np.where(active, volts, -drop)
        dv = mult @ np.where(active, slopes, 0.)
        return float(v), float(v+i*dv)

    def point(i):
        v = max(0., curve(i)[0])
        return dict(i=i, v=v, p=v*i, bypassed=int(mult @ (switch <= i)))

    voc = curve(0)[0]

    def invert(v):
        return brentq(lambda i: curve(i)[0]-v, 0., switch[-1],
                      xtol=1e-32, rtol=2e-15, maxiter=200)

    isc = invert(0)
    peaks = []
    edges = [0.] + [float(k) for k in switch if k < isc] + [isc]
    for l, h in zip(edges, edges[1:]):
        on = switch > l
        if curve(l, on)[1] <= 0 or curve(h, on)[1] >= 0:
            continue
        # Maximise power directly in normalised interval coordinates.
        result = minimize_scalar(lambda z: -point(l+(h-l)*z)['p'], bounds=(0, 1),
                                 method='bounded', options={'xatol': 1e-13})
        require(result.success, 'scalar minimisation failed')
        # Refine the peak position for comparing the reported current and voltage.
        i = brentq(lambda u: curve(u, on)[1], l, h, xtol=1e-32, rtol=2e-15)
        peak = point(i)
        require(abs(peak['p']+result.fun) < 1e-6, 'independent optimisers disagree')
        peaks.append(peak)
    best = max(peaks, key=lambda p: p['p'])
    low, high = spec['window']
    within = None
    if low <= voc:
        points = [point(invert(low)), point(invert(min(high, voc)))]
        points.extend(p for p in peaks if low <= p['v'] <= high)
        within = max(points, key=lambda p: p['p'])
    # Sweep every monotone span, find all crossings and classify gaps.
    # For 100% keep isolated equality points instead of looking for sign changes.
    knots = sorted(edges + [p['i'] for p in peaks])
    watts = [point(i)['p'] for i in knots]
    watts[-1] = 0.
    def ranges(level):
        target = best['p']*(level/100)
        crossings = set()
        for a, b, l, h in zip(knots, knots[1:], watts, watts[1:]):
            if l == target:
                crossings.add(a)
            if min(l,h) < target < max(l,h):
                crossings.add(brentq(lambda i: point(i)['p']-target, a, b,
                                     xtol=1e-32, rtol=2e-15, maxiter=180))
        ranges = []
        for i in sorted(crossings, reverse=True):
            v = curve(i)[0]
            if ranges and point((prev+i)/2)['p'] >= target:
                ranges[-1][1] = v
            else:
                ranges.append([v,v])
            prev = i
        rows = []
        for a,b in ranges:
            inside = [max(a,low),min(b,high)]
            rows.append([a,b]+(inside if inside[0]<=inside[1] else []))
        return rows
    def best_at(vmin):
        eligible = [p for p in peaks if vmin <= p['v'] <= high]
        edge = point(invert(vmin))
        return max([edge, point(invert(min(high, voc)))]+eligible, key=lambda p:p['p']),edge
    return dict(voc=voc, isc=isc, peaks=peaks, best=best, within=within,
                ceiling=min(high,voc), best_at=best_at,
                coverage=[ranges(level) for level in LEVELS])


def verify(expected, actual):
    errors = dict(i=0., v=0., p=0.)

    def value(unit, x, y):
        require(type(y) in (int, float) and math.isfinite(y), 'expected finite number')
        error = abs(x-y)
        # Retain the relative test even for sub-nanowatt dark-section maxima.
        require(error <= max(1e-22, abs(x)*1e-7), (unit, x, y))
        errors[unit] = max(errors[unit], error)

    def match(a, b):
        if a is None:
            require(b is None, 'spurious peak')
            return
        require(isinstance(b, dict), 'missing peak')
        require(type(b['bypassed']) is int and b['bypassed'] == a['bypassed'], 'bypass count')
        for key in ('i', 'v', 'p'):
            value(key, a[key], b[key])

    value('v', expected['voc'], actual['voc'])
    value('i', expected['isc'], actual['isc'])
    require(len(expected['peaks']) == len(actual['peaks']), 'wrong peak count')
    for p, q in zip(expected['peaks'], actual['peaks']):
        match(p, q)
    for key in ('best', 'within'):
        match(expected[key], actual[key])
    require(len(actual['coverage'])==len(LEVELS), 'target count')
    for lvl, rows, result in zip(LEVELS, expected['coverage'], actual['coverage']):
        require(result['percent']==lvl, 'target label')
        if expected['best']:
            value('p', expected['best']['p']*lvl/100, result['target'])
        else:
            require(result['target'] is None, 'dark target')
        require(len(rows)==len(result['ranges']), 'range count')
        for values, row in zip(rows, result['ranges']):
            data=[row['low'],row['high']]+(row['inside'] or [])
            require(len(values)==len(data), 'window clipping')
            for x,y in zip(values,data):
                value('v',x,y)
    prev=0.
    for row in actual['limits']:
        value('v',prev,row['low'])
        require(row['high']>prev, 'empty regime')
        for fraction in (.05,.5,.95):
            vmin=prev+fraction*(row['high']-prev)
            winner,edge=expected['best_at'](vmin)
            if row['fixed'] is None:
                value('p',winner['p'],edge['p'])
                value('v',winner['v'],vmin)
            else:
                match(winner,row['fixed'])
        prev=row['high']
    value('v',expected['ceiling'],prev)
    return errors


def negative(expected, answer):
    failures = 0
    for path, change in [
        (['limits'], []), (['limits', 0, 'fixed'], None), (['coverage', 2, 'ranges'], []), (['coverage', 4, 'ranges', 0, 'high'], -1),
        (['voc'], -1), (['isc'], False), (['peaks'], []), (['peaks', 0, 'i'], -2),
        (['best', 'v'], None), (['within', 'p'], 0.), (['within'], None),
        (['best', 'bypassed'], 1), (['peaks', 0, 'p'], float('nan')), (['best', 'p'], expected['best']['p']+.01)
    ]:
        damaged = deepcopy(answer)
        dst = damaged
        for key in path[:-1]:
            dst = dst[key]
        dst[path[-1]] = change
        try:
            verify(expected, damaged)
        except AssertionError:
            failures += 1
        else:
            raise AssertionError(('accepted corruption', path))
    return failures


def main():
    jobs = list(fixtures())
    raw = subprocess.run(['node', 'bridge.mjs', *map(str, LEVELS)], cwd=Path(__file__).resolve().parent,
                         text=True, input=json.dumps(jobs), stdout=subprocess.PIPE,
                         check=True, timeout=45)
    answers = json.loads(raw.stdout)
    require(len(jobs) == len(answers), 'missing output')
    rows = []
    for k, (job, answer) in enumerate(zip(jobs, answers)):
        expected = reference(job)
        try:
            rows.append(verify(expected, answer))
        except AssertionError as exc:
            raise AssertionError((k, job, exc.args)) from exc
        if k == 0:
            rejected = negative(expected, answer)
    maxima = {m: float(format(max(row[m] for row in rows), '.4g')) for m in 'ivp'}
    print(json.dumps(dict(seed=SEED, seeded=144, fixed=16, cases=len(rows),
                          peaks=sum(len(a['peaks']) for a in answers),
                          multicrest=sum(len(a['peaks'])>1 for a in answers),
                          empty_windows=sum(a['within'] is None for a in answers),
                          target_sets=len(LEVELS)*len(jobs),
                          voltage_bands=sum(len(c['ranges']) for a in answers for c in a['coverage']),
                          limit_regimes=sum(len(a['limits']) for a in answers),
                          max_abs_error=maxima, corruptions_rejected=rejected),
                     sort_keys=True, indent=2))


if __name__ == '__main__':
    main()
