# KRONOS — Technical Gap Analysis

**Inspection baseline:** repository `leonardoaranhaa/Kronos`, branch `main`, commit `383e52b843e434d9cbffb397b5065e5ce1405635`.
**Evidence source:** repository README and `docs/ENGINEERING_PLAN.md`, plus the implementation map inspected during M0. This document records gaps and verification needs; it is not a test report.
**Safety scope:** research and paper simulation only. No order submission, credentials or execution testing.

## Status vocabulary

- **Documented/implemented:** repository documentation or code indicates the capability exists. This does not automatically prove runtime correctness.
- **Partial:** some implementation exists, but an important acceptance condition remains.
- **Unverified:** repository evidence is insufficient to claim the behavior works end-to-end.
- **Required:** engineering work needed to close the gap.

## 1. Executive assessment

KRONOS is beyond a blank prototype. The repository describes public Binance data ingestion, candle validation, historical snapshots, official Kronos model integration, futures data, research evaluation, walk-forward validation, market-intelligence modules, paper simulation and a React terminal.

The main engineering risk is no longer simply missing features. It is proving that the existing components compose into a trustworthy research system: complete data, reproducible model inference, temporally valid experiments, observable failure states and a hard boundary between simulation and any legacy execution code.

Do not begin with a wholesale rewrite. First prove the current paths, close the highest-risk evidence gaps, and only then consolidate interfaces or expand scope.

## 2. Gap register

### G0 — Execution isolation and secret hygiene

**Observed:** README and engineering plan state that `server/order_execution.ts` is legacy code, is not imported by the research server, and is not part of the research deployment path. Documentation states the public data pipeline requires no exchange key or secret.

**Gap:** documentation and a current import statement are weaker than a durable architectural guard. The repository should automatically prove that the legacy module cannot be reached by server entry points, build artifacts, deployment configuration or tests. Historical credential-like values also require careful review; do not reproduce or use any values.

**Required evidence:**
- Static dependency/import test covering server entry points and production build graph.
- Deployment artifact inspection proving legacy execution code is excluded or inert.
- CI guard against secret material and credential-like literals.
- Review of repository history for previously committed real credentials; rotate any that were real. Do not print or reuse them.

**Priority:** Critical.

### G1 — OHLCV completeness and interval boundaries

**Observed:** engineering plan describes canonical candles, validation of OHLCV, alignment, duplicates, gaps and mixed-series data; historical REST import and snapshot hashes are documented.

**Gap:** detecting gaps between received rows does not prove the requested interval is complete. A truncated import can omit the leading or trailing part of a requested range while every returned candle is internally valid. Completeness needs an expected start, end, interval and expected candle count, with explicit handling of exchange listing boundaries and unavailable periods.

**Required evidence:**
- Boundary tests for missing first candle, missing last candle, empty response and truncated final page.
- Expected-count and interval-coverage checks.
- Pagination tests covering cursor progress, overlaps, duplicates and rate-limit retry.
- REST/WebSocket reconciliation and reconnect tests.
- Manifest reports requested range versus actual range and completeness status.

**Priority:** Critical.

### G2 — Canonical market and instrument contracts

**Observed:** current product is crypto-first and documentation centers on Binance pairs and futures datasets.

**Gap:** no verified, repository-wide canonical contract has been established here for venue, instrument, market type and source semantics across all modules. Expanding to multiple exchanges before this is settled risks exchange-specific assumptions leaking into feature and research logic.

**Required evidence:**
- Canonical identifiers for venue, instrument, quote/base assets and market type.
- Explicit spot/perpetual distinction, contract units and volume semantics.
- Adapter conformance fixtures and normalization tests.
- Timezone and event-time conventions documented and enforced.

**Priority:** High, before adding another venue.

### G3 — Official Kronos inference reproducibility

**Observed:** `docs/ENGINEERING_PLAN.md` pins upstream source revision `67b630e67f6a18c9e9be918d9b4337c960db1e9a`, model `NeoQuasar/Kronos-small` and tokenizer `NeoQuasar/Kronos-Tokenizer-base`. The plan records official predictor API integration and removal of random prediction fallback as implemented.

**Gap:** the plan explicitly leaves clean dependency installation, model artifact download and inference verification against upstream examples unchecked. Configuration and code presence are not proof of a successful reproducible inference.

**Required evidence:**
- Clean environment installation.
- Verified source/model/tokenizer revisions and artifact hashes.
- Inference on a fixed validated snapshot.
- Repeated-run comparison and documented numeric tolerances.
- Explicit failure tests for missing weights, tokenizer, dependency and worker process.

**Priority:** Critical.

### G4 — Temporal leakage prevention

**Observed:** README and engineering plan describe chronological splits, walk-forward, purging/embargo and validation workflows.

**Gap:** presence of validation machinery does not prove every feature, label, crawler, event join, model-tuning and reporting path respects point-in-time availability. A single future-data leak invalidates the affected evaluation.

**Required evidence:**
- Inventory of every data path used in each experiment.
- Point-in-time tests for features, labels, funding, open interest, order book, news and crawler events.
- Purge/embargo tests with overlapping label horizons.
- Tests ensuring hyperparameter selection does not inspect final test periods.
- Negative tests that intentionally inject future information and confirm detection.

**Priority:** Critical.

### G5 — Replay determinism and experiment provenance

**Observed:** engineering plan documents deterministic chronological replay and SHA-256 manifests for normalized snapshots. README documents backtest and validation reports.

**Gap:** end-to-end reproducibility still needs proof that a run can be reconstructed from immutable inputs, model artifacts, code revision, configuration, random seeds and dependency/runtime versions. A snapshot hash alone is insufficient if the rest of the experiment is not recorded.

**Required evidence:**
- One manifest schema for each experiment.
- Frozen input snapshot and model artifact references.
- Code revision, parameters, seed, timeframe, horizon and evaluation dates.
- Repeated replay from the same manifest with matching outputs within documented tolerances.
- Clear distinction between forecast evaluation and paper-strategy simulation.

**Priority:** High.

### G6 — Evaluation quality and baselines

**Observed:** README describes validation reports, walk-forward, purging, deflated Sharpe/PBO and baseline comparisons. Engineering plan lists MAE/RMSE and out-of-sample comparison as required work.

**Gap:** metric presence does not establish forecast advantage. The engineering plan still lists forecast evaluation and comparisons as incomplete. Reports need sample counts, uncertainty, regime/horizon slices, costs where applicable and protection against repeated test-set tuning.

**Required evidence:**
- Persistence and simple statistical baselines on identical windows.
- Horizon- and regime-specific metrics.
- Proper separation of forecast metrics and simulated strategy metrics.
- Sample counts, confidence/uncertainty and limitations.
- Frozen final holdout and trial accounting for all model/strategy selection.

**Priority:** High.

### G7 — Futures and market-intelligence data quality

**Observed:** README documents public futures data such as funding, open interest, long/short, taker and book data, plus Aranha/crawler context.

**Gap:** each stream has different units, timestamps, sampling frequencies and availability delays. The same point-in-time and completeness standards used for candles must be applied to every stream. Temporal co-occurrence must not be presented as causality.

**Required evidence:**
- Source-specific schemas, units, event/ingestion timestamps and freshness.
- Missing/stale data behavior.
- Instrument mapping and interval alignment tests.
- Point-in-time joins and deterministic fixtures.
- UI labels identifying source, timestamp and limitations.

**Priority:** High.

### G8 — Observability and operational resilience

**Observed:** engineering plan documents a health endpoint, degraded state and data-quality warnings. It lists persisted forecast/outcome records, structured logs, graceful recovery and latency metrics as incomplete.

**Gap:** a health endpoint alone cannot explain why the feed/model is degraded, how long recovery takes or whether the displayed forecast is stale.

**Required evidence:**
- Structured logs with correlation across import, model and evaluation.
- Feed/model readiness, last successful update and stale thresholds.
- Latency and failure metrics.
- WebSocket reconnect and worker restart tests.
- Persisted forecast/outcome linkage for later evaluation.

**Priority:** Medium-high.

### G9 — Terminal trust and usability

**Observed:** React terminal surfaces and charts exist; README describes research, Aranha, crawler and paper views.

**Gap:** interface consistency, data freshness and traceability need a focused audit. Every metric must communicate its source and state; paper simulation must not be visually confused with a real account or executed order.

**Required evidence:**
- Screen-by-screen data provenance and stale-state audit.
- Shared instrument/timeframe behavior.
- Clear separation of model forecast, observed outcome, backtest and paper simulation.
- Error, empty, loading and degraded states.
- No real-order interaction path.

**Priority:** Medium.

### G10 — Multi-venue and multi-market expansion

**Observed:** product direction is crypto-first; current documented source is Binance.

**Gap:** additional venues and asset classes are a future direction, not a verified capability. Market-specific calendars, units, contracts and data availability cannot be assumed interchangeable.

**Required evidence:**
- Canonical contracts completed.
- One additional venue adapter with conformance suite.
- Parity and gap analysis against source data.
- Separate market-type handling.
- Explicit business/research justification before non-crypto expansion.

**Priority:** Later, after G1–G5.

## 3. Recommended execution order

1. **G0 — Isolate legacy execution and guard the credential boundary.**
2. **G1 — Prove OHLCV requested-range completeness.**
3. **G3 — Reproduce official model inference from a clean environment.**
4. **G4 — Audit and test temporal availability across all research paths.**
5. **G5 — Prove frozen replay and experiment provenance.**
6. **G6/G7 — Validate baselines and point-in-time market-intelligence streams.**
7. **G8/G9 — Improve observability and terminal trust states.**
8. **G2/G10 — Consolidate contracts and expand venues only after the foundation is proven.**

## 4. Evidence limitations

- This is a repository-level gap analysis, not a fresh local test run.
- No model weights were downloaded and no official inference was executed as part of this document.
- No live public stream or full historical import was run as part of this document.
- No order-submission or credential test was run.
- The implementation descriptions above are based on repository documentation and inspected code paths; they should be treated as claims to verify where acceptance evidence is explicitly listed.
- CI history is not equivalent to tests executed during this M0 documentation task.

## 5. M0 exit condition

M0 is complete when these three documents are committed on the isolated architecture branch. M1 begins only after a separate, bounded implementation scope is approved. No merge to `main` is implied by this commit.
