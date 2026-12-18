# ParaSim

Licensed under the [MIT License](LICENSE).

[中文说明](README.zh-CN.md) · [Experiment guide](docs/REPRODUCE.md) · [Contributing](CONTRIBUTING.md)

ParaSim is an offline simulator for pipeline-parallel Transformer training on heterogeneous accelerators. It answers a practical question: when a stage slows down, is a new layer placement worth the cost of moving model state?

Open **index.html** from a local checkout in a modern browser. The interface is in Simplified Chinese. No server, GPU, package install, or external API is required for playback.

![Pipeline timeline and memory estimates](preview.png)

## What to try

| Local page | Experiment |
|---|---|
| [Pipeline timeline](index.html) | Compare synchronous GPipe and 1F1B. Set the microbatch count to 2 and compare the dynamic program with local search. |
| [Scaling](index.html#scale) | Replay 24 cases with 4, 8, or 16 stages. Export the chosen event graph and placement history as JSON. |
| [Calibration](calibration/report.html) | Inspect single-GPU timing samples and errors on held-out sequence lengths. |
| [Placement uncertainty](risk/index.html) | Change the assumed probability of locating the unstable stage correctly. |
| [Slowdown bounds](adaptive/index.html) | Move a single stage from 0.5 to 3 times its nominal compute time. |
| [Switching costs](selection/index.html) | Replay chronological decisions with and without model-state transfers. |

## Main findings

- In the [24 scaling cases](scale/results.csv), optimizing the slowest 20% of simulated iterations cut weighted tail time by 4.23% on average relative to a compute-balancing dynamic program. Against a nominal-time search with the same budget, it **increased** tail time by 0.90% on average.
- In [three fresh traces](selection/results.csv), a policy that observed 21 iterations before choosing a placement kept the nominal plan in all 72 replays. The replays share three traces.
- In an [exploratory stress test](selection/online.csv) with slow iterations starting after the observation window, rolling decisions saved 2.46% over a one-time decision before migration costs. Charging for movement turned that into a 0.48% loss. Estimating the cost before switching yielded a 0.54% saving under the same synthetic assumptions.

Only single-GPU timings were measured on an RTX 4060 Laptop GPU. Cluster compute rates, interconnects, stage slowdowns, and migration are modeled. None of these percentages measures a production cluster speedup.

## Reproduce

Use Node.js 24. Run both commands at the repository root.

~~~sh
node --test
node tools/reproduce.js
~~~

The second command replays the experiments in a temporary directory and checks generated artifacts against the committed versions. See [the guide](docs/REPRODUCE.md) for data provenance and optional CUDA collection.

## Minimal example

~~~js
const {defaults, plan, simulate} = require("./sim");
const config = {...defaults, speeds: [40, 20, 30, 10], batches: 2};
const split = plan(config, "1F1B");
if (!split) throw Error("No placement fits this memory budget");
const result = simulate(config, "1F1B", split);
console.log(split, result.ms, result.peak, result.utilization);
~~~

Compute rates are effective TFLOP/s. Results use milliseconds, GiB, and a compute duty fraction. Each stage owns one serial compute stream. Adjacent links are independent in each direction. Fixed event order reduces timing to the longest path of a dependency graph. See [model assumptions](README.zh-CN.md) and [limitations](docs/REPRODUCE.md).

## Research context

[GPipe](https://arxiv.org/abs/1811.06965), [DAPPLE](https://arxiv.org/abs/2007.01045), [HetPipe](https://arxiv.org/abs/2005.14038), and [Alpa](https://arxiv.org/abs/2201.12023) motivate the questions studied here. ParaSim isolates contiguous layer placement with fixed stage order. It does not reproduce these systems in full.
