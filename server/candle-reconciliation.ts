import { CanonicalCandle } from '../shared/types';
import { validateCanonicalCandle } from './candle-validation';

export interface CandleValueMismatch {
  openTime: number;
  fields: string[];
}

export interface CandleReconciliationResult {
  valid: boolean;
  historicalCount: number;
  streamCount: number;
  missingFromStream: number[];
  missingFromHistorical: number[];
  duplicateHistorical: number[];
  duplicateStream: number[];
  mismatches: CandleValueMismatch[];
  errors: string[];
}

function candleKey(candle: CanonicalCandle): string {
  return [candle.venue, candle.symbol, candle.interval, candle.openTime].join('|');
}

function duplicateOpenTimes(candles: CanonicalCandle[]): number[] {
  const seen = new Set<string>();
  const duplicates = new Set<number>();
  for (const candle of candles) {
    const key = candleKey(candle);
    if (seen.has(key)) duplicates.add(candle.openTime);
    seen.add(key);
  }
  return [...duplicates].sort((a, b) => a - b);
}

/**
 * Compares historical REST candles with stream/replay candles without mutating,
 * deduplicating, repairing or preferring either source.
 */
export function reconcileCandleSources(
  historical: CanonicalCandle[],
  stream: CanonicalCandle[]
): CandleReconciliationResult {
  const errors: string[] = [];
  const reference = historical[0] ?? stream[0];
  const all = [...historical, ...stream];
  for (const [sourceName, series] of [['historical', historical], ['stream', stream]] as const) {
    let previousOpenTime = -Infinity;
    for (const candle of series) {
      const validation = validateCanonicalCandle(candle);
      if (!validation.valid) errors.push(...validation.errors.map(error => `${sourceName} ${candle.openTime}: ${error}`));
      if (candle.openTime <= previousOpenTime) errors.push(`${sourceName} series is not strictly chronological`);
      previousOpenTime = candle.openTime;
    }
  }

  if (historical.length === 0) errors.push('historical series is empty');
  if (stream.length === 0) errors.push('stream series is empty');
  if (reference) {
    for (const candle of all) {
      if (candle.venue !== reference.venue ||
          candle.symbol !== reference.symbol ||
          candle.interval !== reference.interval) {
        errors.push('reconciliation contains mixed venue, symbol or interval values');
        break;
      }
    }
  }

  const historicalDuplicates = duplicateOpenTimes(historical);
  const streamDuplicates = duplicateOpenTimes(stream);
  if (historicalDuplicates.length) errors.push('historical series contains duplicate candles');
  if (streamDuplicates.length) errors.push('stream series contains duplicate candles');

  const historicalByTime = new Map<number, CanonicalCandle>();
  const streamByTime = new Map<number, CanonicalCandle>();
  for (const candle of historical) {
    if (!historicalByTime.has(candle.openTime)) historicalByTime.set(candle.openTime, candle);
  }
  for (const candle of stream) {
    if (!streamByTime.has(candle.openTime)) streamByTime.set(candle.openTime, candle);
  }

  const missingFromStream = [...historicalByTime.keys()]
    .filter(time => !streamByTime.has(time)).sort((a, b) => a - b);
  const missingFromHistorical = [...streamByTime.keys()]
    .filter(time => !historicalByTime.has(time)).sort((a, b) => a - b);
  const mismatches: CandleValueMismatch[] = [];

  for (const [openTime, historicalCandle] of historicalByTime) {
    const streamCandle = streamByTime.get(openTime);
    if (!streamCandle) continue;
    const fields: string[] = [];
    for (const field of ['closeTime', 'open', 'high', 'low', 'close', 'volume', 'quoteVolume'] as const) {
      if (historicalCandle[field] !== streamCandle[field]) fields.push(field);
    }
    if (fields.length) mismatches.push({ openTime, fields });
  }

  if (missingFromStream.length) errors.push('stream series is missing historical candles');
  if (missingFromHistorical.length) errors.push('historical series is missing stream candles');
  if (mismatches.length) errors.push('historical and stream candle values differ');

  return {
    valid: errors.length === 0,
    historicalCount: historical.length,
    streamCount: stream.length,
    missingFromStream,
    missingFromHistorical,
    duplicateHistorical: historicalDuplicates,
    duplicateStream: streamDuplicates,
    mismatches: mismatches.sort((a, b) => a.openTime - b.openTime),
    errors
  };
}
