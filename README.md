# ShadeCrest

[Open the explorer](https://loaff123.github.io/shadecrest/) · [简体中文](#简体中文)

Raise the minimum voltage of the example solar string from **105 V to 107 V** and the best operating point jumps from **105 V to 139.32 V**. The dominant peak is already outside the window. A second peak takes over when the voltage floor passes **106.479 V**.

ShadeCrest is a small lab for exploring that switch. Edit the light on individual sections of a photovoltaic string, inspect every peak and find the disjoint voltage ranges that can deliver a target power. A separate table shows the effect of restoring light to one section at a time. The solver runs locally in the browser or in Node.

## Try it offline

Run the included scenario with Node 24. No packages or network required.

```sh
node cli.mjs demo
```

| Rooftop shadow, simulated | Voltage | DC power | Bypassed sections |
|---|---:|---:|---:|
| Global maximum | 92.40 V | 432.90 W | 3 |
| Best between 105 and 180 V | 105.00 V | 336.79 W | 3 |
| First stop from the high side | 165.16 V | 164.72 W | 0 |

The window excludes 96.11 W of the modelled potential. Stopping at the first peak leaves another 172.07 W unused. Checking only peaks inside the window misses the 105 V boundary. The [full output](evidence/demo.json) retains the unrounded values.

For a local web copy, run the following from the source directory. Open [the local lab](http://127.0.0.1:8000/shadecrest/) and keep the server running while loading the page.

```sh
dest=$(mktemp -d)
python3 -B release.py --site "$dest/shadecrest"
python3 -m http.server 8000 --bind 127.0.0.1 --directory "$dest"
```

1. In **Rooftop shadow**, leave the target at 70%. Inside the window, 105–106.792 V and 134.444–142.244 V both work. The gap matters.
2. Change **Min V** to 107 and apply. Only the upper band survives. Try the rows under **Vary the lower limit** to explore other switches.
3. Reset, then restore section 6. Available power rises to 508.56 W. Try restoring 4 instead after another reset. Gains from separate trials cannot be added.
4. Select a peak or click the curve to inspect a point. Use Tab and the arrow keys on the sliders. The controls also work after disconnecting once the page has loaded.

## Bring a string

Save this UTF-8 JSON or edit [roof.json](examples/roof.json). The four fields are required. Order numbers the sections. Permuting the sections leaves the ideal series response unchanged.

```json
{"irradiance":[1000,1000,1000,450,450,200,1000,1000,1000],"temperature":25,"drop":0.5,"window":[105,180]}
```

Use 1–24 integer effective irradiances from 0 to 1200 W/m², common cell temperature −10 to 75 °C, fixed bypass drop 0.2 to 1 V and two increasing voltage limits from 0 to 700 V. Use up to three decimal places, no exponents or duplicate keys, maximum 8 KiB. The optional target is an integer percentage of the unrestricted maximum from 1 to 100, default 70.

```sh
node cli.mjs bands examples/roof.json 70
node cli.mjs analyse examples/roof.json
node cli.mjs export examples/roof.json new-study 70
node cli.mjs check examples/roof.json new-study 70
node --test verify.mjs
```

Export creates a new directory. Check recomputes the six files and compares their bytes on the same runtime. Import **string.json** to replay the inputs. Set the target separately as recorded in **analysis.json**, which includes the lower-limit table. **peaks.csv** gives operating points, **bands.csv** the full and clipped target intervals, **curve.csv** samples for plotting, and **recovery.csv** the single-section trials.

## Limits and evidence

All examples are simulations. Each section is an idealised third of the public CS5P-220M example. The model assumes a common temperature and a fixed bypass drop. The first-stop rule is a teaching baseline. Real trackers can search repeatedly. This tool cannot predict energy yield, hot spots or safe equipment settings.

A uniform current grid came close on the test set, with a mean shortfall of 0.0086 W. The useful outputs here are the peak inventory, window transitions and target intervals. See [methods, test commands and rights](REPORT.md) and [acceptance criteria](ACCEPTANCE.md). All rights reserved.

## 简体中文

把示例组串的最低电压从 **105 V 提高到 107 V**，最佳工作电压会从 **105 V 跳到 139.32 V**。全局最高峰早已落在允许范围之外。当下限越过 **106.479 V** 时，另一个峰的功率超过边界上的功率。

ShadeCrest 用于研究局部遮阴下的光伏串联电路。可以调节各段光照，检查所有功率峰，查找达到目标功率的各个电压区间，并比较逐段恢复光照的效果。

使用 Node 24 执行 `node cli.mjs demo` 即可离线复现，无需安装依赖。网页可用上方的 Python 命令启动，右上角切换简体中文。网页加载后可断网计算和导入导出。

- 在“屋顶阴影”中，全局最大功率为 432.90 W，105–180 V 范围内的最高值为 336.79 W，从高压侧遇峰即停只能得到 164.72 W。
- 保持 70% 目标，范围内有两段电压满足要求，分别为 105–106.792 V 和 134.444–142.244 V。将最低电压改为 107 V 后，只剩后一段。点击下限区间可试用其中点。
- 还原后，仅将第 6 段恢复到最亮水平，范围内功率升至 508.56 W。逐段增益不能相加。点击曲线或峰值可移动探针，滑块支持键盘操作。

输入见上方 JSON。按顺序给出 1–24 段的整数有效辐照度 0–1200 W/m²、共同电池温度 −10 至 75 °C、恒定旁路压降 0.2–1 V 和递增的电压上下限 0–700 V。文件最大 8 KiB，最多三位小数，不接受指数和重复键。用 `string.json` 导入电路，再按 `analysis.json` 设置目标百分比。默认目标是全局峰值的 70%。按上方命令导出、核对六份文件并运行测试。

所有结果均为稳态直流模拟。每段按公开示例参数的三分之一建模，旁路压降和均匀温度属于简化假设。首停策略仅作对照，实际设备可能定期重新搜索。不可据此推断实测发电量、热斑或安全设置。详见[技术报告与复现步骤](REPORT.md)。保留所有权利。
