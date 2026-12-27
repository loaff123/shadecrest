# ShadeCrest technical report

## What the tool answers

A voltage limit can exclude the strongest peak of a shaded series string. At that point a secondary peak competes with the power at the limit. The [PVsyst module-layout example](https://www.pvsyst.com/help/project-design/shadings/electrical-shadings-module-layout/i-v-curves-of-one-mppt-input.html) describes this choice for an MPPT input. [Sandia's PV modelling workshop](https://pvpmc.sandia.gov/app/uploads/sites/243/2022/10/2010_PVMC-Workshop-Report_SAND2011-3419.pdf) discusses shading and subarray tracking. [SMA's documentation](https://manuals.sma.de/SBSExx-US-50/en-US/11369412491.html) illustrates periodic searches in hardware.

This lab takes effective irradiances directly. It can answer the inverse questions of which voltage floors change the winning point and which voltages meet a given power target. It does not reconstruct shadows from geometry, simulate parallel strings or represent any vendor's control loop. The examples are constructed scenarios for study. No field data or hardware measurements were used.

## Equations and search

The [public pvlib example](https://pvlib-python.readthedocs.io/en/v0.10.4/gallery/iv-modeling/plot_singlediode.html) supplies the numerical module parameters and six operating conditions. [ACCEPTANCE.md](ACCEPTANCE.md) lists the constants. Splitting into three equal series sections is an assumption about the electrical model. It makes no claim about the internal wiring of a commercial module.

With T in K, t in °C, r = T/298.15 and g = irradiance/1000, the De Soto translation used here is

```text
a   = 2.6373 r / 3            Rs = 1.065 / 3
q   = 3 g / 381.68            IL = g (5.114 + 0.004539 (t − 25))
Eg  = 1.121 (1 − 0.0002677 (t − 25))
I0  = 8.196e−10 r³ exp[(1.121/298.15 − Eg/T) / k]
x   = Vsection + Rs I
0   = I − IL + I0 expm1(x/a) + q x
```

The last residual increases strictly with x. The engine solves it with safeguarded Newton steps or bisection. At zero irradiance q and IL vanish, giving x = a log(1 − I/I0) up to bypass. Each section clamps at −drop. Substituting that voltage gives a monotone scalar equation for its switch current. Group identical irradiances, sort the switches and stop at zero string voltage.

Within each open interval every active section has slope −Rs − 1/D, where D = q + I0 exp(x/a)/a. Its second derivative is −I0 exp(x/a)/(a² D³). Thus total V decreases and P = IV has P″ = 2V′ + IV″ < 0 while the string produces positive power. Each interval has at most one smooth maximum. At a clamp the slope of P jumps upward, ruling out a new interior maximum at the corner. Solve P′ = 0 when the two one-sided derivatives bracket a peak. Include both voltage-window endpoints when choosing the best allowed point. Neither sampling density nor the canvas size sets the optimum.

The first-stop comparator starts at the highest feasible voltage, moves toward lower voltage and stops at the first decline or the opposite edge. It can stop immediately. Increasing sections without a peak are crossed. If the window is out of reach, the optimum is null and the available power is counted as zero for differences. An all-dark string has no positive-power point. Each restoration substitutes the largest original irradiance into one section and solves the whole string again.

For target power, split each concave piece at its peak, bracket the two possible crossings and merge touching intervals before mapping back to voltage. At 100% an isolated peak is a zero-width interval. For the lower-limit table, start at the fixed ceiling or open circuit and expand the allowed current interval. On a rising branch that beats the previous record, bisect where it first ties that record. Between crossings the optimum either stays at a fixed point or follows the voltage floor. Adjacent regimes share endpoints. With a floor of 106.47903848 V in the default example, the boundary and 139.32011892 V peak are effectively tied at 309.324511 W.

All calculations use double precision. Near-coincident peaks and switches can be numerically indistinguishable. Exact ties in the reported optimum favour the first candidate in increasing current. The plot is a sampled polyline including switches, peaks and window endpoints. Use the table and numeric files for close comparisons. Very weak illumination can produce mathematically nonzero nanowatt results with little physical meaning. There is no avalanche, cell mismatch within a section, thermal feedback, time evolution, inverter efficiency or protection model.

## Implementation

- `engine.mjs` exposes `trace`, `solve`, `study`, `coverage` and `lowerLimits`. A trace supports current and voltage queries over the generating quadrant. A study also returns a curve, single-section trials and a floor sweep. The latter uses null in the fixed column for a moving boundary. The bound of 24 sections keeps repeated solves interactive. Each trace has at most one interval per distinct irradiance, each evaluating a sum over groups. Trying each distinct restoration adds a further factor up to the number of sections.
- `app.mjs` and `worker.mjs` keep one solve in flight and coalesce pending edits. Probe and threshold changes use the active trace. Static relative assets run under a project subpath. There is no telemetry, remote solver or storage of imported files. An offline reload requires a local server.
- `io.mjs` and `cli.mjs` validate input, serialise deterministic results and check exports. The CLI exits 2 for a rejected job. Check is a replay comparison, without authentication of origin. Last digits and JSON bytes may differ across math runtimes.
- `release.py` stages an eight-file static site including .nojekyll or builds a fixed-order timestamped ZIP with a SHA-256 manifest. The site excludes all validation dependencies.

## Evidence

| Check | Result on the recorded Linux environment |
|---|---|
| [Independent SciPy inverse](evidence/reference.json) | 16 fixed and 144 seeded cases, seed 824571. All 1,043 peaks, including 136 multi-peak cases, matched. 19 empty windows including all-dark. Maximum absolute difference 4.657 × 10⁻¹¹ W. 800 target sets, 871 bands and 868 lower-limit regimes checked. |
| [pvlib 0.13.1](evidence/pvcheck.json) | 11 uniform cases including six public conditions. Nine shaded cases with 30 peaks and 254 active-section replays, including repeats. Residual below 10⁻⁷ A. |
| Corruption controls | SciPy check rejected 14 alterations, pvlib check rejected 36 and CLI check rejected 36 same-size file edits. |
| [Comparison](evidence/comparison.json) | Six examples plus 144 synthetic cases, seed 49152. One infeasible window. Of 149 feasible cases, 22 grid ties and 73 first-stop ties within 10⁻⁶ W. |
| [Stress](evidence/stress.json) | Six 24-section jobs, including close irradiances, dark sections and a 1 mV window. Maximum elapsed 216.96 ms. Process peak RSS 47,480 KiB. |
| Interface | Chromium 1366×900, 390×844, 320×720 and 768×1024. Reload, both languages, keyboard and labels, plot, switches, 40 rapid edits on desktop, malformed and offline imports, all six downloads compared bytewise with CLI, asset hashes and console checks. |

The independent inverse uses SciPy Wright omega in place of the section iteration, Brent roots and bounded maximisation. It checks critical points, crosses the power level on monotone intervals and verifies each reported lower-limit regime at 5%, 50% and 95% of its width. It shares the model assumptions. The pvlib replay independently computes full-module voltages and divides by three. Its additional 4,097-point grid gives a lower bound only. Numerical agreement tests implementation consistency. It cannot establish physical accuracy.

The current grid receives the exact allowable current endpoints for free and as many equally spaced samples as the main trace's string evaluations. The count includes string slope calls and inversion, excluding individual section setup, rendering, secondary studies and file generation. A derivative evaluation can cost more than a point sample. First stop uses the resolved peaks as an idealised rule. This comparison measures solution quality, without a claim about execution speed or commercial MPPT yield.

The grid missed **0.00857 W on average**, at most 0.11684 W (record 45, zero-based). That small difference makes a dense grid a reasonable alternative for approximate power alone. First stop missed 102.92 W on average, at most 787.13 W (record 149). Sampling intentionally includes severe mismatch. These figures do not estimate losses on a typical roof. Stress measurements include solving, single-section trials, the floor sweep, plotting samples and serialisation in one Node process, excluding browser painting. Timing varies by host.

## Reproduce

Use the versions in runtime.lock on Linux. Core analysis and unit tests need only Node. For the optional checks install the pinned verification packages in a fresh virtual environment and make Chromium available on PATH. Run from the source directory. Substitute an allowed CPU for 0 on restricted hosts.

```sh
set -eu
tmp=$(mktemp -d)
python3 -m venv "$tmp/venv"
py="$tmp/venv/bin/python"
"$py" -m pip install --only-binary=:all: -r requirements.txt
"$py" -m pip check
node --test verify.mjs
node cli.mjs demo > "$tmp/demo.json"
cmp "$tmp/demo.json" evidence/demo.json
"$py" -I -B check-cli.py
"$py" -I -B reference.py > "$tmp/reference.json"
"$py" -I -B pvcheck.py > "$tmp/pvcheck.json"
taskset -c 0 node --max-old-space-size=192 benchmark.mjs > "$tmp/comparison.json"
taskset -c 0 node --max-old-space-size=192 benchmark.mjs --stress > "$tmp/stress.json"
"$py" -B browser.py "$tmp/screens"
for name in reference pvcheck comparison
do
  cmp "$tmp/$name.json" "evidence/$name.json"
done
"$py" -I -B release.py "$tmp/ShadeCrest.zip"
```

The browser test serves only the staged subtree on loopback. Append `--live` to the browser command with a fresh output directory to check the hosted version. Hardware, library versions and numerical precision affect exact comparisons. For a downloaded ZIP use `sha256sum -c MANIFEST.sha256` after extraction inside ShadeCrest. Tests cannot replace physical validation, assistive technology testing or real phone testing. Browser sizes are emulated viewports.

## Rights

Original code, interface and example scenarios. All rights reserved. No separate open-source licence is granted. The parameter values above are numerical inputs. No third-party implementation, external font, binary or dependency tree is bundled. Optional tests use pvlib, NumPy, SciPy, h5py, pandas, python-dateutil and idna (BSD-3-Clause, with separate component notices where applicable), Playwright, requests and tzdata (Apache-2.0), greenlet (MIT and PSF-2.0), typing_extensions (PSF-2.0), certifi (MPL-2.0), pyee, pytz, charset-normalizer and urllib3 (MIT), and Chromium under its own terms.
