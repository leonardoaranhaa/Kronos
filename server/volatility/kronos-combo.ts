import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadForecastCache } from '../forecast-cache';
import type { FundingPrint, KlineBar } from '../futures/parse';
import { futuresRoot, symbolDir } from '../futures/paths';
import { readJsonl } from '../futures/store';
import { readTrials, trialId, upsertTrial } from '../validation/trials';
import { buildKronosObservations, judgeKronosVol, kronosCacheFile, kronosDecisionIndexes, type KronosObservation } from './kronos-vol';
import { dieboldMariano, qlike } from './losses';
import { fitRidgeVol, predictRidgeVol } from './models';
import { KRONOS_VOL_PROTOCOL, VOL_PROTOCOL, kronosVolFloor, volKronosFamily } from './protocol';

/**
 * Phase 2 of docs/PLANO.md. Does the Kronos dispersion add anything the HAR-RV does not have?
 * Frozen before it was scored. Same points, same target and same cache as kronos-vol-v2.
 *
 * base:  log RV(next 6h) ~ log rvDay + log rvWeek + log rvMonth          (ridge, standardized, λ = 1)
 * combo: the same regressors + log(Kronos sample variance)
 * Both refit at every decision on earlier decisions only (labels closed: stride 12 > horizon 6),
 * both forecast exp(xβ) with the same floor. The only difference is the Kronos column.
 *
 * Passes only if the combo has lower mean QLIKE than the base, one-sided Diebold-Mariano
 * p < 0.05, on at least 30 points. Counted as one trial in the vol-kronos family.
 */
export const KRONOS_COMBO_PROTOCOL = Object.freeze({
  id: 'kronos-combo-v1',
  registeredAt: '2026-11-28T09:42:00.000Z',
  base: KRONOS_VOL_PROTOCOL.id,
  minTrainRows: VOL_PROTOCOL.minTrainRows,
  minTestObservations: KRONOS_VOL_PROTOCOL.minTestObservations,
  dmAlpha: KRONOS_VOL_PROTOCOL.dmAlpha
});

export interface ComboResult {
  verdict: 'aprovada' | 'reprovada' | 'inconclusiva';
  points: number;
  qlikeCombo: number | null;
  qlikeBase: number | null;
  pValue: number | null;
  /** Standardized coefficient of log Kronos in the last combo fit. */
  kronosBeta: number | null;
  sentence: string;
}

function baseRow(row: KronosObservation): number[] | null {
  const values = [row.harDay, row.harWeek, row.harMonth];
  if (values.some(value => !(value > 0))) return null;
  return values.map(value => Math.log(value));
}

function comboRow(row: KronosObservation): number[] | null {
  const base = baseRow(row);
  return base && row.forecast > 0 ? [...base, Math.log(row.forecast)] : null;
}

function floor(value: number | null): number | null {
  return value === null ? null : Math.max(kronosVolFloor(), value);
}

function mean(values: readonly number[]): number | null {
  const finite = values.filter(Number.isFinite);
  return finite.length ? finite.reduce((sum, value) => sum + value, 0) / finite.length : null;
}

export function scoreKronosCombo(rows: readonly KronosObservation[]): ComboResult {
  const comboLoss: number[] = [];
  const baseLoss: number[] = [];
  let kronosBeta: number | null = null;
  for (let index = KRONOS_COMBO_PROTOCOL.minTrainRows; index < rows.length; index++) {
    const train = rows.slice(0, index);
    const basePairs = train.map(row => ({ x: baseRow(row), y: row.realized })).filter(pair => pair.x !== null);
    const comboPairs = train.map(row => ({ x: comboRow(row), y: row.realized })).filter(pair => pair.x !== null);
    const baseModel = fitRidgeVol(basePairs.map(pair => pair.x as number[]), basePairs.map(pair => pair.y));
    const comboModel = fitRidgeVol(comboPairs.map(pair => pair.x as number[]), comboPairs.map(pair => pair.y));
    const xb = baseRow(rows[index]);
    const xc = comboRow(rows[index]);
    if (!baseModel || !comboModel || !xb || !xc) continue;
    const fb = floor(predictRidgeVol(baseModel, xb));
    const fc = floor(predictRidgeVol(comboModel, xc));
    if (fb === null || fc === null) continue;
    const lb = qlike(fb, rows[index].realized);
    const lc = qlike(fc, rows[index].realized);
    if (lb === null || lc === null) continue;
    baseLoss.push(lb);
    comboLoss.push(lc);
    kronosBeta = comboModel.beta[comboModel.beta.length - 1] ?? null;
  }
  const points = comboLoss.length;
  const qlikeCombo = mean(comboLoss);
  const qlikeBase = mean(baseLoss);
  const dm = dieboldMariano(comboLoss, baseLoss, KRONOS_VOL_PROTOCOL.dmLag, KRONOS_VOL_PROTOCOL.dmHorizon);
  const enough = points >= KRONOS_COMBO_PROTOCOL.minTestObservations && qlikeCombo !== null && qlikeBase !== null;
  const verdict = !enough
    ? 'inconclusiva'
    : (qlikeCombo as number) < (qlikeBase as number) && dm.pValue !== null && dm.pValue < KRONOS_COMBO_PROTOCOL.dmAlpha
      ? 'aprovada'
      : 'reprovada';
  const f = (value: number | null, digits = 4) => value === null ? 'n/d' : value.toFixed(digits);
  const sentence = `Protocolo ${KRONOS_COMBO_PROTOCOL.id}, ${points} pontos. HAR em log com o Kronos: QLIKE ${f(qlikeCombo)}; sem o Kronos: ${f(qlikeBase)}; p de Diebold-Mariano ${f(dm.pValue)}. Coeficiente padronizado do log da dispersão no último ajuste: ${f(kronosBeta, 3)}.`;
  return { verdict, points, qlikeCombo, qlikeBase, pValue: dm.pValue, kronosBeta, sentence };
}

function planParams(): Record<string, unknown> {
  return {
    protocol: KRONOS_COMBO_PROTOCOL.id,
    registeredAt: KRONOS_COMBO_PROTOCOL.registeredAt,
    base: KRONOS_COMBO_PROTOCOL.base,
    kind: 'kronos-combinacao',
    symbol: 'BTCUSDT',
    horizon: KRONOS_VOL_PROTOCOL.horizonBars,
    model: 'har-log+kronos'
  };
}

export function registerComboTrial(trialLog: string, sharpe: number | null = null, periods: number | null = null, measured = false): void {
  const params = planParams();
  upsertTrial(trialLog, {
    id: trialId(volKronosFamily(), 'kronos-combo', params),
    family: volKronosFamily(),
    strategy: 'kronos-combo',
    recordedAt: KRONOS_COMBO_PROTOCOL.registeredAt,
    trials: 1,
    sharpe,
    periods,
    source: measured ? 'habilidade medida depois do pre-registro, sem Sharpe de operação' : 'pre-registro antes do teste',
    params
  });
}

export function runKronosCombo(options: { root?: string; trialLog?: string } = {}): ComboResult {
  const trialLog = options.trialLog ?? 'reports/trial-log.jsonl';
  if (!readTrials(trialLog).some(row => row.strategy === 'kronos-combo')) registerComboTrial(trialLog);
  const root = options.root ?? futuresRoot();
  const klines = readJsonl<KlineBar>(join(symbolDir(root, 'BTCUSDT'), 'klines-1h.jsonl'))
    .filter(bar => bar.openTime >= Date.parse(VOL_PROTOCOL.windowStart) && bar.openTime < Date.parse(VOL_PROTOCOL.windowEnd))
    .sort((a, b) => a.openTime - b.openTime);
  const funding = readJsonl<FundingPrint>(join(symbolDir(root, 'BTCUSDT'), 'funding.jsonl'));
  const cache = loadForecastCache(kronosCacheFile(klines).path, kronosCacheFile(klines).sha);
  const rows = buildKronosObservations(klines, kronosDecisionIndexes(klines), cache, funding);
  const result = scoreKronosCombo(rows);
  registerComboTrial(trialLog, null, result.points, true);
  return result;
}

/**
 * The 4-path variance has ~80% relative error; it may hide a real signal. This re-runs both
 * Kronos gates, unchanged, on 32 paths per decision (same seed rule, T and top_p, same points).
 * Frozen before the 32-path cache existed. Two trials in vol-kronos: kronos-vol-s32, kronos-combo-s32.
 */
export const KRONOS_S32_PROTOCOL = Object.freeze({
  id: 'kronos-s32-v1',
  registeredAt: '2026-11-28T09:45:00.000Z',
  sampleCount: 32,
  gates: [KRONOS_VOL_PROTOCOL.id, KRONOS_COMBO_PROTOCOL.id]
});

/**
 * Fine-tuning (Fase 5). Frozen before training started: scripts/kronos-finetune.py trains only
 * the Kronos-small predictor on BTCUSDT 1h from 2020-01 to 2024-10 (all before the test window),
 * with the pretrained tokenizer frozen, lr 4e-5, batch 16, 2 epochs, seed 42, 90/10 split by time,
 * best validation loss kept. The fine-tuned model is then scored on the same 32-path cache recipe
 * and judged by the same two gates, unchanged. Two trials: kronos-vol-ft, kronos-combo-ft.
 * If validation loss never improves on the pretrained model, nothing is saved and both trials are
 * recorded as not run (the pretrained result already stands).
 */
export const KRONOS_FT_PROTOCOL = Object.freeze({
  id: 'kronos-ft-v1',
  registeredAt: '2026-11-28T16:55:00.000Z',
  sampleCount: 32,
  modelDir: 'models/kronos-small-btc1h',
  trainData: 'data/finetune/BTCUSDT_1h_2020-01_2024-10.csv',
  trainEnd: '2024-10-31T23:00:00.000Z',
  lr: 4e-5,
  batch: 16,
  epochs: 2,
  seed: 42,
  gates: [KRONOS_VOL_PROTOCOL.id, KRONOS_COMBO_PROTOCOL.id]
});

interface Variant {
  protocol: string;
  registeredAt: string;
  sampleCount: number;
  strategies: readonly string[];
  cacheTag: string;
  symbol?: string;
  jobFile: string;
  modelId?: string;
  extra?: Record<string, unknown>;
}

const S32: Variant = {
  protocol: KRONOS_S32_PROTOCOL.id,
  registeredAt: KRONOS_S32_PROTOCOL.registeredAt,
  sampleCount: KRONOS_S32_PROTOCOL.sampleCount,
  strategies: ['kronos-vol-s32', 'kronos-combo-s32'],
  cacheTag: '',
  jobFile: join('data', 'research-cache', 'kronos-s32-job.json')
};

const FT: Variant = {
  protocol: KRONOS_FT_PROTOCOL.id,
  registeredAt: KRONOS_FT_PROTOCOL.registeredAt,
  sampleCount: KRONOS_FT_PROTOCOL.sampleCount,
  strategies: ['kronos-vol-ft', 'kronos-combo-ft'],
  cacheTag: 'ft1',
  jobFile: join('data', 'research-cache', 'kronos-ft-job.json'),
  modelId: KRONOS_FT_PROTOCOL.modelDir,
  extra: {
    trainData: KRONOS_FT_PROTOCOL.trainData,
    trainEnd: KRONOS_FT_PROTOCOL.trainEnd,
    lr: KRONOS_FT_PROTOCOL.lr,
    batch: KRONOS_FT_PROTOCOL.batch,
    epochs: KRONOS_FT_PROTOCOL.epochs,
    seed: KRONOS_FT_PROTOCOL.seed
  }
};

/**
 * Out-of-sample replication of the only Kronos result that passed (kronos-combo-ft on BTCUSDT,
 * p = 0.0001). Frozen before any ETH or SOL forecast from the fine-tuned model existed.
 * The same fine-tuned predictor (trained on BTCUSDT only, nothing re-fit), the same 32-path recipe,
 * the same frozen window, and the combination gate kronos-combo-v1 unchanged, on ETHUSDT and SOLUSDT.
 * The replication passes only if BOTH symbols pass. The stand-alone gate is not re-run (it failed on BTC).
 * Two trials in vol-kronos: kronos-combo-ft-eth, kronos-combo-ft-sol (family total 9 of 10).
 */
export const KRONOS_FT_REPLICA_PROTOCOL = Object.freeze({
  id: 'kronos-ft-replica-v1',
  registeredAt: '2026-11-29T02:45:00.000Z',
  source: KRONOS_FT_PROTOCOL.id,
  symbols: ['ETHUSDT', 'SOLUSDT'] as const,
  sampleCount: KRONOS_FT_PROTOCOL.sampleCount,
  gate: KRONOS_COMBO_PROTOCOL.id,
  rule: 'as duas moedas precisam ser aprovadas'
});

function replicaVariant(symbol: 'ETHUSDT' | 'SOLUSDT'): Variant {
  const short = symbol.slice(0, 3).toLowerCase();
  return {
    protocol: KRONOS_FT_REPLICA_PROTOCOL.id,
    registeredAt: KRONOS_FT_REPLICA_PROTOCOL.registeredAt,
    sampleCount: KRONOS_FT_REPLICA_PROTOCOL.sampleCount,
    strategies: [`kronos-combo-ft-${short}`],
    cacheTag: `ft1_${symbol}`,
    symbol,
    jobFile: join('data', 'research-cache', `kronos-ft-${short}-job.json`),
    modelId: KRONOS_FT_PROTOCOL.modelDir,
    extra: { source: KRONOS_FT_PROTOCOL.id, modelTrainedOn: 'BTCUSDT', rule: KRONOS_FT_REPLICA_PROTOCOL.rule }
  };
}

export const REPLICA_SYMBOLS = KRONOS_FT_REPLICA_PROTOCOL.symbols;

export function writeReplicaJobs(trialLog = 'reports/trial-log.jsonl'): string[] {
  return REPLICA_SYMBOLS.map(symbol => {
    const variant = replicaVariant(symbol);
    registerVariant(variant, trialLog, null, false);
    return writeJob(variant, {});
  });
}

export function runKronosReplica(options: { root?: string; trialLog?: string } = {}): {
  verdict: 'aprovada' | 'reprovada' | 'inconclusiva';
  cells: { symbol: string; result: VariantResult }[];
} {
  const cells = REPLICA_SYMBOLS.map(symbol => ({ symbol, result: runVariant(replicaVariant(symbol), options) }));
  const complete = cells.every(cell => cell.result.forecasts === cell.result.expected);
  const verdicts = cells.map(cell => cell.result.combo.verdict);
  const verdict = !complete || verdicts.includes('inconclusiva') ? 'inconclusiva' : verdicts.every(v => v === 'aprovada') ? 'aprovada' : 'reprovada';
  return { verdict, cells };
}

function variantParams(variant: Variant, strategy: string): Record<string, unknown> {
  return {
    protocol: variant.protocol,
    registeredAt: variant.registeredAt,
    sampleCount: variant.sampleCount,
    gate: strategy.includes('combo') ? KRONOS_COMBO_PROTOCOL.id : KRONOS_VOL_PROTOCOL.id,
    symbol: variant.symbol ?? 'BTCUSDT',
    horizon: KRONOS_VOL_PROTOCOL.horizonBars,
    ...(variant.extra ?? {})
  };
}

function registerVariant(variant: Variant, trialLog: string, points: number | null, measured: boolean): void {
  for (const strategy of variant.strategies) {
    const params = variantParams(variant, strategy);
    upsertTrial(trialLog, {
      id: trialId(volKronosFamily(), strategy, params),
      family: volKronosFamily(),
      strategy,
      recordedAt: variant.registeredAt,
      trials: 1,
      sharpe: null,
      periods: points,
      source: measured ? 'habilidade medida depois do pre-registro, sem Sharpe de operação' : 'pre-registro antes do teste',
      params
    });
  }
}

export function registerS32Trials(trialLog: string, points: number | null = null, measured = false): void {
  registerVariant(S32, trialLog, points, measured);
}

export function registerFtTrials(trialLog: string, points: number | null = null, measured = false): void {
  registerVariant(FT, trialLog, points, measured);
}

function frozenKlines(root: string, symbol = 'BTCUSDT'): KlineBar[] {
  return readJsonl<KlineBar>(join(symbolDir(root, symbol), 'klines-1h.jsonl'))
    .filter(bar => bar.openTime >= Date.parse(VOL_PROTOCOL.windowStart) && bar.openTime < Date.parse(VOL_PROTOCOL.windowEnd))
    .sort((a, b) => a.openTime - b.openTime);
}

function writeJob(variant: Variant, options: { root?: string; file?: string }): string {
  const root = options.root ?? futuresRoot();
  const symbol = variant.symbol ?? 'BTCUSDT';
  const klines = frozenKlines(root, symbol);
  const cache = kronosCacheFile(klines, variant.sampleCount, variant.cacheTag);
  const file = options.file ?? variant.jobFile;
  mkdirSync(join('data', 'research-cache'), { recursive: true });
  writeFileSync(file, JSON.stringify({
    klinesFile: join(symbolDir(root, symbol), 'klines-1h.jsonl'),
    windowStartMs: Date.parse(VOL_PROTOCOL.windowStart),
    windowEndMs: Date.parse(VOL_PROTOCOL.windowEnd),
    openTimes: kronosDecisionIndexes(klines).map(index => klines[index].openTime),
    context: VOL_PROTOCOL.kronosContext,
    horizon: VOL_PROTOCOL.kronosHorizonBars,
    sampleCount: variant.sampleCount,
    datasetSha256: cache.sha,
    cacheFile: cache.path,
    ...(variant.modelId ? { modelId: variant.modelId } : {})
  }));
  return file;
}

/** Job files for scripts/kronos-dispersion-cache.py. */
export function writeS32Job(options: { root?: string; file?: string } = {}): string {
  return writeJob(S32, options);
}

export function writeFtJob(options: { root?: string; file?: string } = {}): string {
  return writeJob(FT, options);
}

export interface VariantResult {
  skill: ReturnType<typeof judgeKronosVol>;
  combo: ComboResult;
  forecasts: number;
  expected: number;
}

function runVariant(variant: Variant, options: { root?: string; trialLog?: string }): VariantResult {
  const trialLog = options.trialLog ?? 'reports/trial-log.jsonl';
  registerVariant(variant, trialLog, null, false);
  const root = options.root ?? futuresRoot();
  const symbol = variant.symbol ?? 'BTCUSDT';
  const klines = frozenKlines(root, symbol);
  const funding = readJsonl<FundingPrint>(join(symbolDir(root, symbol), 'funding.jsonl'));
  const file = kronosCacheFile(klines, variant.sampleCount, variant.cacheTag);
  const cache = loadForecastCache(file.path, file.sha);
  const indexes = kronosDecisionIndexes(klines);
  const forecasts = indexes.filter(index => cache.has(klines[index].openTime)).length;
  const rows = buildKronosObservations(klines, indexes, cache, funding);
  const skill = judgeKronosVol(rows);
  const combo = scoreKronosCombo(rows);
  // A partial cache is not a measurement: only a full one is recorded as measured.
  if (forecasts === indexes.length) registerVariant(variant, trialLog, rows.length, true);
  return { skill, combo, forecasts, expected: indexes.length };
}

export function runKronosS32(options: { root?: string; trialLog?: string } = {}): VariantResult {
  return runVariant(S32, options);
}

export function runKronosFt(options: { root?: string; trialLog?: string } = {}): VariantResult {
  return runVariant(FT, options);
}
