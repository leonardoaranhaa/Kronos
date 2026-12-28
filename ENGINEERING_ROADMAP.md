# KRONOS — Engineering Roadmap

**Baseline:** `main` at `383e52b843e434d9cbffb397b5065e5ce1405635`.
**Operating mode:** research and paper simulation only. No real orders, credentials or financial execution.
**Rule:** a phase is complete only when code, tests and reproducible evidence support its acceptance criteria. A checklist item is not complete merely because a module or endpoint exists.

## Delivery sequence

### M0 — Architecture and repository baseline

**Goal:** establish an agreed system map, delivery order and evidence-based gap list without changing existing implementation.

Deliverables:
- `ARCHITECTURE.md`
- `ENGINEERING_ROADMAP.md`
- `TECHNICAL_GAP_ANALYSIS.md`

Acceptance:
- Existing modules and trust boundaries are mapped.
- Implemented, partial and unverified capabilities are distinguished.
- No existing source/configuration file is modified by this milestone.

### M1 — Data Engine integrity

**Goal:** make every research dataset complete, canonical, auditable and reproducible.

Work:
1. Define canonical instrument, venue, market-type and timeframe contracts.
2. Define explicit OHLCV volume semantics and timestamp conventions.
3. Verify requested-range completeness, including leading/trailing candles and expected row counts.
4. Test REST pagination, rate-limit retry, WebSocket reconnect and REST/stream reconciliation.
5. Validate duplicates, ordering, alignment, gaps, mixed series and malformed rows.
6. Produce immutable/versioned raw and normalized snapshots with manifests and hashes.
7. Expose data-quality and freshness status to the terminal.

Acceptance:
- Tests cover malformed, duplicate, missing, out-of-order, mixed-symbol and boundary-truncated datasets.
- A requested import can prove its actual coverage or fail explicitly.
- A snapshot can be reloaded and its manifest/hash independently verified.
- No exchange credential is required for the public-data path.

### M2 — Official Quant Model

**Goal:** reproduce official Kronos inference in a clean, documented environment.

Work:
1. Keep upstream source revision pinned.
2. Verify the model and tokenizer artifact identities.
3. Document supported runtime/dependency versions and installation procedure.
4. Run official upstream-compatible inference on a frozen, validated input.
5. Persist complete prediction provenance and explicit worker error states.
6. Compare inference output across repeat runs and document numerical/runtime tolerances.

Acceptance:
- Clean install succeeds from documented instructions.
- Official inference runs without a random/synthetic fallback.
- Model, tokenizer, source revision, input snapshot, context and horizon are recorded.
- Failure to load or infer is visible and never represented as a valid forecast.

### M3 — Research and temporal validation

**Goal:** make all forecast and strategy research resistant to temporal leakage and reproducible.

Work:
1. Inventory every feature, label, signal, tuning and evaluation path.
2. Define availability time for each input and outcome.
3. Add tests proving features at time t cannot read later information.
4. Verify chronological splits, walk-forward boundaries, purge and embargo logic.
5. Separate forecast metrics from paper-strategy metrics.
6. Compare with persistence and other simple baselines.
7. Record all experiment parameters, seeds, code revisions and dataset manifests.
8. Report metrics by horizon and market regime without tuning on the final test period.

Acceptance:
- Automated look-ahead tests cover all production research paths.
- Frozen inputs/configuration reproduce replay and evaluation results within documented tolerances.
- Baselines use identical evaluation windows and comparable costs where relevant.
- Reports disclose sample size, dates, limitations and uncertainty.
- No result is described as predictive advantage without out-of-sample evidence.

### M4 — Market Intelligence

**Goal:** make multi-source context timestamped, quality-aware and independently testable.

Work:
1. Standardize timestamps and instrument mapping across candles, funding, open interest, book and trade data.
2. Record source freshness, gaps and collection failures.
3. Validate event windows and prevent use of events that were not yet available at decision time.
4. Test order-flow and derivatives calculations against deterministic fixtures.
5. Separate descriptive context from causal claims and model signals.

Acceptance:
- Each displayed metric has source, timestamp, unit and freshness.
- Missing/stale inputs are explicit.
- Historical evaluation uses only context available at the simulated decision time.
- Event co-occurrence is not presented as proof of causation.

### M5 — Professional Terminal

**Goal:** expose research evidence and system state through a coherent professional interface.

Work:
1. Audit existing Desk, ProChart and other views before redesign.
2. Define navigation and shared instrument/timeframe selection.
3. Present feed/model/data readiness and warnings.
4. Present forecasts with model provenance, horizon and uncertainty where supported.
5. Provide research experiment comparison and reproducible replay.
6. Clearly label paper simulation and simulated fills.
7. Add structured logs, latency and failure visibility.

Acceptance:
- The UI never presents stale/invalid data as current.
- Every forecast/report can be traced to its model and input snapshot.
- Research, forecast and paper-simulation results are clearly differentiated.
- No user interface path submits a real order.

### M6 — Multi-venue and multi-market expansion

**Goal:** add new data sources without coupling quantitative logic to venue-specific APIs.

Work:
1. Complete canonical instrument/venue/market contracts.
2. Add one new public-data adapter at a time.
3. Validate parity and timestamp semantics against source fixtures.
4. Treat spot, perpetual and other derivative products as distinct market types.
5. Only after crypto adapters are stable, assess whether non-crypto asset classes merit dedicated adapters and data models.

Acceptance:
- Adapter conformance suite passes for every venue.
- Research modules consume canonical contracts, not venue payloads.
- Data lineage, completeness and replay guarantees remain intact.
- Scope expansion is justified by validated data availability and research requirements.

## Priority order

| Priority | Workstream | Why it comes first |
|---|---|---|
| P0 | Execution isolation and credential boundary | Prevent accidental crossing from research into real financial execution |
| P1 | Data completeness and canonical contracts | Model quality cannot exceed input-data quality |
| P2 | Official model reproducibility | Establish what model is actually being measured |
| P3 | Temporal integrity and replay | Prevent invalid research conclusions |
| P4 | Evaluation baselines and reporting | Determine whether outputs add measurable value |
| P5 | Observability and terminal usability | Make failures and evidence inspectable |
| P6 | New venues/markets | Expand only after core contracts are reliable |

## Operating cadence

For each engineering cycle:
1. Select one bounded milestone and define acceptance tests before implementation.
2. Inspect affected modules and callers; do not restructure by assumption.
3. Implement only the approved scope on an isolated branch.
4. Run only offline/research tests that cannot submit orders or use credentials.
5. Record exact commands, environment, commit and test results.
6. Review the diff for accidental changes, secrets and execution-path coupling.
7. Mark work complete only after evidence is available.

## Explicit exclusions

- No live order submission, broker account integration or credential use.
- No deployment of financial execution.
- No tests that submit orders.
- No merging to `main` without separate explicit authorization.
- No broad refactor or file moves as a substitute for a dependency audit.
- No claim that a roadmap target is implemented until verified.
