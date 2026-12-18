# Contributing to ParaSim

Use Node.js 24. Run node --test and node tools/reproduce.js before submitting a change. Explain any intended numerical differences and include the minimal configuration that exhibits them.

- For scheduler changes, test event dependencies, compute-stream exclusion, directional transfers, activation lifetimes and a closed-form case.
- For placement changes, compare with enumeration on a small instance. Report the objective, search budget, feasibility checks and baseline.
- For measurements, keep training, validation and prospective samples identifiable. Record hardware, software versions, sampling order, units and random seeds. Remove identifying paths and unrelated data.
- For a browser change, check local file playback, keyboard navigation, a narrow viewport and JSON export. Include a screenshot when useful.

Keep raw measurements separate from synthetic stress tests. Include negative results and avoid interpreting simulated improvements as measured cluster throughput.
