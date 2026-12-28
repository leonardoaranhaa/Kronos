# KRONOS — Architecture

**Status:** Architecture target and current-state map, based on repository inspection at `main` commit `383e52b843e434d9cbffb397b5065e5ce1405635`.
**Scope:** Research, public market-data ingestion, official-model inference, historical evaluation, observability and paper simulation. This document does not authorize live trading or financial execution.

## 1. Product direction

KRONOS is being developed as two related but separately governed products:

1. **KRONOS Core:** deterministic data, quantitative research, inference, evaluation and simulation services.
2. **KRONOS Terminal:** a professional interface for inspecting markets, model outputs, research evidence, replay and system health.

The initial operating domain is crypto markets. The architecture should avoid hard-coding exchange-specific formats into quantitative and research logic so that additional venues and, later, other asset classes can be added through explicit adapters. This is a design direction, not a claim that multi-asset support is already complete.

## 2. Architectural principles

- **Research-only boundary:** public market data, model inference, historical evaluation and paper simulation are in scope. Real order submission, broker credentials and financial execution are out of scope.
- **Evidence before claims:** every forecast or research result must identify its data, model/code revision, configuration, time range and evaluation method.
- **Determinism:** identical frozen inputs and configuration should reproduce the same replay and evaluation outputs, subject to documented numerical/runtime tolerances.
- **Temporal integrity:** features must use only information available at decision time; labels and outcomes must be strictly later than the observation window.
- **Fail closed:** invalid, incomplete, stale or mixed-series data must be rejected or explicitly marked degraded rather than silently repaired into trusted research data.
- **Model provenance:** the official upstream Kronos implementation and pinned model artifacts are the reference for Kronos inference. No random or synthetic fallback may be represented as an official model prediction.
- **Separation of concerns:** ingestion, canonical data, model inference, research evaluation, presentation and simulation have explicit contracts.
- **Observable operation:** readiness, data quality, model availability, failures and latency must be inspectable.

## 3. Current repository map

The following is a logical map of observed responsibilities. It is not a proposal to rename or move existing files.

| Area | Observed implementation |
|---|---|
| Public market data | Binance REST/WebSocket ingestion and historical import |
| Candle quality | Canonical candle validation, duplicate/gap/series checks |
| Model inference | Python worker configured for official Kronos source and model artifacts |
| Research/evaluation | Backtest, walk-forward and validation modules/reports |
| Futures research data | Public funding, open-interest, long/short, taker and book-related collection/import |
| Market intelligence | Crawler and Aranha analysis components |
| Paper simulation | Simulated fills, local paper state and audit records |
| Terminal | React client, including Desk and ProChart surfaces |
| Legacy execution | `server/order_execution.ts` remains in repository history/tree as legacy code; README and engineering plan state it is not imported by the research server |

The current README describes a crypto-first product with BTCUSDT as the initial model workflow, public Binance data, the official `NeoQuasar/Kronos-small` model and tokenizer, a research panel, paper simulation, Aranha and crawler views. Existing functionality should be preserved unless a separately approved change explicitly alters it.

## 4. Target logical architecture

### 4.1 Market adapters

Adapters translate venue-specific public data into canonical contracts.

Initial adapter:
- Binance public REST historical candles.
- Binance public WebSocket finalized klines.
- Public futures datasets/streams where implemented.

Future adapters should declare venue, market type, instrument identity, timeframe, source timestamps, event timestamps and source-specific metadata. Spot and perpetual/futures markets must remain distinguishable.

### 4.2 Canonical data and quality

A canonical data layer should provide:
- Instrument and venue identity.
- Market type (for example spot or perpetual).
- OHLCV with explicit volume semantics.
- Candle open/close timestamps and interval.
- Source and ingestion metadata.
- Validation findings and completeness status.

Quality checks should cover OHLC consistency, nonnegative volume, timestamp alignment, duplicates, ordering, gaps, mixed instruments/intervals and expected interval boundaries. A gap audit over the rows received is not sufficient to prove full coverage: requested start/end boundaries and expected candle count must also be checked.

Raw source records and normalized snapshots should remain distinguishable. Each research snapshot should have a manifest containing its interval, instrument, market, venue, schema/version, row count, validation summary and cryptographic hash.

### 4.3 Storage and provenance

Separate, logically identifiable data classes:
1. Raw source snapshots.
2. Validated canonical snapshots.
3. Derived features.
4. Model inputs/outputs.
5. Research experiment records and reports.
6. Paper-simulation events.

Do not overwrite historical research inputs in place. New imports or transformations should create new immutable or versioned artifacts. A manifest should link an experiment to the exact source snapshot and code/configuration.

### 4.4 Quantitative engine

The quantitative engine consumes canonical, time-valid data and produces versioned outputs:
- Feature calculations.
- Market/regime descriptors.
- Official Kronos inference.
- Explicit baseline forecasts.
- Forecast uncertainty and calibration diagnostics, where implemented and validated.

A prediction record should identify model name/revision, artifact/tokenizer identity, input window, forecast horizon, timestamps, configuration, status and provenance. Model unavailability must be an explicit error/degraded state, not a substitute prediction.

### 4.5 Research engine

The research engine evaluates forecasts and hypotheses without connecting to execution:
- Deterministic replay.
- Chronological train/validation/test splits.
- Walk-forward evaluation.
- Purging/embargo where label windows overlap.
- Look-ahead and feature-availability tests.
- Baseline comparisons.
- Horizon/regime-specific metrics.
- Experiment manifests and reproducible reports.

Forecast accuracy and strategy simulation are separate questions and must have separate metrics and reports. Any strategy-like output remains a research hypothesis; paper fills are simulated observations, not executed trades.

### 4.6 Market intelligence

Order-flow, funding, open interest, book and event context should be timestamped and treated as independent evidence streams. Coincidence in time does not establish causality. Missing or stale sources must be visible and must not be silently interpreted as neutral market facts.

### 4.7 Terminal

The terminal should expose the same provenance and quality state as the Core. Target workspaces:
- Overview / system health.
- Markets and instruments.
- Quantitative forecasts and model status.
- Order-flow and derivatives context.
- Research lab and experiment comparison.
- Historical replay.
- Paper simulation history.

These are target workspaces, not a claim that every page is currently implemented. The terminal must not imply that a simulated action was sent to an exchange.

## 5. Critical trust boundaries

1. **Public data boundary:** only public market-data endpoints are required for research ingestion.
2. **Model boundary:** official upstream source and model artifacts are version-pinned and independently verifiable.
3. **Research boundary:** all evaluation reads frozen, identified inputs and enforces temporal availability.
4. **Simulation boundary:** paper state and simulated fills remain separate from any real account or exchange API.
5. **Execution boundary:** legacy order-execution code must remain isolated from the research server, build/deploy path and tests. No credentials, order endpoints or live execution are to be introduced as part of this roadmap.

The README and engineering plan state that the legacy execution module is not imported by the research server. This is a documented current-state claim; continued isolation should be enforced with automated dependency/import checks and deployment checks, not convention alone.

## 6. Architecture decisions still requiring evidence

- Prove a clean installation and inference with the pinned official model and tokenizer.
- Prove deterministic replay from a frozen snapshot and manifest.
- Prove full requested-range candle completeness, including leading/trailing boundaries.
- Prove no look-ahead leakage across all feature, label, tuning and evaluation paths.
- Prove isolation of legacy execution code from server, build, deployment and CI.
- Establish measured latency, recovery and health behavior for ingestion and model inference.
- Define canonical instrument/market contracts before adding additional venues.

## 7. Non-goals

- Real-money trading or order submission.
- Broker/exchange account integration or credential handling.
- Claims of guaranteed returns, accuracy or predictive advantage.
- Rewriting the repository into a new directory structure before a dependency and behavior audit.
- Enabling a new market or venue merely because the target architecture anticipates it.
