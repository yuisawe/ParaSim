# Reproduction guide

Use Node.js 24 from the repository root. The core simulator has no third-party JavaScript dependencies. The browser pages also work offline.

## Verify without replacing local data

~~~sh
node --test
node tools/reproduce.js
~~~

The checker copies source and input traces to a new temporary directory. It regenerates the artifacts below, compares UTF-8 text after normalizing line endings and removes its own temporary copy. An exception or mismatch gives a nonzero exit code. Console-only repeat calibration runs are smoke checks. The original checkout is unchanged.

| Entry point | Outputs relative to the script folder |
|---|---|
| experiment.js | results.csv, captured from standard output |
| sweep.js | sweep.csv |
| calibration/validate.js | validation.csv, profile.json, report.html |
| risk/run.js and risk/check.js | scores.csv, sensitivity.csv |
| risk/location.js | location.csv, data.js |
| adaptive/run.js | results.csv, choices.js |
| scale/bench.js | results.csv, cases.js |
| selection/run.js | results.csv, stress.csv, sensitivity.csv, online.csv, data.js |

Running individual generators writes to the checkout. Run scale/bench.js before selection/run.js when changing the search. Browser data files are generated and should never be edited manually.

## Measurement provenance

All traces contain per-layer forward and backward CUDA event times and the change in allocated bytes after the forward pass. The four-layer microbenchmark uses FP16, causal attention, a GELU MLP, batch size one and no optimizer update. Each process warms up before collection. Files live under calibration/.

| Trace names | Hidden width | Role |
|---|---:|---|
| samples, repeat, confirm | 1024 | Sequence interpolation, repeated timing and the 63 training multipliers at sequence length 512 |
| test1, test2 | 1024 | First placement evaluation |
| location1, location2 | 1024 | Uncertain-stage evaluation |
| guard1, guard2 | 1024 | Slowdown-bound evaluation |
| wide1, wide2 | 2048 | Scaling evaluation |
| wide3, wide4, wide5 | 2048 | Chronological evaluation, 21 observations followed by 63 future iterations per process |

The first 11 files each contain 21 samples for six lengths. The final three contain 84 consecutive samples at length 512. Several experiments reuse samples. The effective number of independent hardware runs is much smaller than the number of simulated rows.

## Optional CUDA collection

On a Windows machine with a compatible NVIDIA GPU, the original environment used Python 3.12, PyTorch 2.7.1 with CUDA 12.6, and an RTX 4060 Laptop GPU. Recollection replaces the named trace. Use a separate checkout if you want to retain the published reference results.

~~~powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install torch==2.7.1 --index-url https://download.pytorch.org/whl/cu126
.\.venv\Scripts\python.exe calibration/measure.py --run wide3
~~~

Use --help for all run names. New timing samples will differ. The checker deliberately flags differences until affected results are regenerated. No numerical tolerance is used for stored CSV files beyond rounding already performed by the generators.

## Interpretation

For S tokens and width H, a layer uses an estimated 24SH² + 4S²H forward FLOPs and twice that backward. Transfers cost latency plus 2SH bytes divided by link bandwidth. State estimates use 12H² parameters at 16 bytes each and saved activations of 16SH bytes per layer per live microbatch. The optional calibration profile only applies to a single stage. Peak memory omits allocator fragmentation, workspaces, embeddings and communication buffers.

For each possible unstable stage, compute the mean of the largest 20% of iteration times with fractional weight at the boundary. Weight those conditional means by the assumed stage probabilities. This differs from pooling the observations first. Gains are computed per configuration and then averaged. A positive gain denotes a reduction in time.

The model assumes a fixed resource order, asynchronous sends, FIFO traffic per direction, no shared fabric contention and one unstable stage. The migration model charges serialized direct copies for layers whose owner changes. It omits planning, overlapping transfers and synchronization overhead. A 5% bound applies only in the stated fixed graph for one multiplier in [0.5,3], relative to the baseline used by that experiment. Single-device timing and enumeration do not validate absolute multi-GPU performance.
