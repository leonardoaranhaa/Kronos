import {
  CanonicalCandle,
  CandleSeriesQuality,
  CandleValidationResult
} from '../shared/types';

const INTERVAL_MS: Record<string, number> = {
  '1s': 1_000,
  '1m': 60_000, '3m': 180_000, '5m': 300_000, '15m': 900_000,
  '30m': 1_800_000, '1h': 3_600_000, '2h': 7_200_000,
  '4h': 14_400_000, '6h': 21_600_000, '8h': 28_800_000,
  '12h': 43_200_000, '1d': 86_400_000, '3d': 259_200_000,
  '1w': 604_800_000
};

function intervalAlignmentOffset(interval: string): number {
  // Binance weekly candles open on Monday 00:00 UTC.
  return interval === '1w' ? 345_600_000 : 0;
}

export function intervalToMilliseconds(interval: string): number | null {
  return INTERVAL_MS[interval] ?? null;
}

export function validateCanonicalCandle(candle: CanonicalCandle): CandleValidationResult {
  const errors: string[] = [];
  const intervalMs = intervalToMilliseconds(candle.interval);

  if (typeof candle.venue !== 'string' || !candle.venue.trim()) errors.push('venue is required');
  if (typeof candle.symbol !== 'string' || !candle.symbol.trim()) errors.push('symbol is required');
  if (intervalMs === null) errors.push(`unsupported interval: ${candle.interval}`);

  const fields = [
    ['openTime', candle.openTime], ['closeTime', candle.closeTime],
    ['ingestedAt', candle.ingestedAt], ['open', candle.open],
    ['high', candle.high], ['low', candle.low], ['close', candle.close],
    ['volume', candle.volume]
  ] as const;
  for (const [field, value] of fields) {
    if (!Number.isFinite(value)) errors.push(`${field} must be finite`);
  }
  if (candle.quoteVolume !== undefined && (!Number.isFinite(candle.quoteVolume) || candle.quoteVolume < 0)) {
    errors.push('quoteVolume must be finite and non-negative');
  }

  if (candle.openTime < 0 || candle.closeTime < 0 || candle.ingestedAt < 0) {
    errors.push('timestamps must be non-negative Unix milliseconds');
  }
  if (candle.closeTime <= candle.openTime) errors.push('closeTime must be later than openTime');
  if (intervalMs !== null) {
    const alignmentOffset = intervalAlignmentOffset(candle.interval);
    if ((candle.openTime - alignmentOffset) % intervalMs !== 0) {
      errors.push('openTime is not aligned to the interval boundary');
    }
    if (candle.closeTime !== candle.openTime + intervalMs - 1) {
      errors.push('closeTime does not match the inclusive interval boundary');
    }
  }
  if (candle.open <= 0 || candle.high <= 0 || candle.low <= 0 || candle.close <= 0) {
    errors.push('OHLC prices must be greater than zero');
  }
  if (candle.volume < 0) errors.push('volume cannot be negative');
  if (candle.high < candle.low) errors.push('high cannot be lower than low');
  if (candle.high < candle.open || candle.high < candle.close) {
    errors.push('high must be greater than or equal to open and close');
  }
  if (candle.low > candle.open || candle.low > candle.close) {
    errors.push('low must be less than or equal to open and close');
  }
  if (!['historical', 'websocket', 'replay'].includes(candle.source)) {
    errors.push('source must be historical, websocket or replay');
  }
  return { valid: errors.length === 0, errors };
}

export interface CandleCoverageResult {
  valid: boolean;
  errors: string[];
  requestedStartTime: number;
  requestedEndTime: number;
  effectiveEndTime: number;
  firstExpectedOpenTime: number | null;
  lastExpectedOpenTime: number | null;
  expectedCount: number;
  receivedCount: number;
  missingOpenTimes: number[];
  unexpectedOpenTimes: number[];
}

/**
 * Verifies coverage of the completed candles in [requestedStartTime, requestedEndTime).
 * The asOfTime boundary excludes candles that were not yet closed at the audit time.
 */
export function auditCandleCoverage(
  candles: CanonicalCandle[],
  requestedStartTime: number,
  requestedEndTime: number,
  interval: string,
  asOfTime: number
): CandleCoverageResult {
  const errors: string[] = [];
  const intervalMs = intervalToMilliseconds(interval);
  if (intervalMs === null) errors.push(`unsupported interval: ${interval}`);
  if (![requestedStartTime, requestedEndTime, asOfTime].every(Number.isFinite)) {
    errors.push('coverage timestamps must be finite Unix milliseconds');
  }
  if (requestedStartTime < 0 || requestedEndTime <= requestedStartTime || asOfTime < 0) {
    errors.push('coverage range must be non-negative and requestedStartTime must be before requestedEndTime');
  }
  if (errors.length > 0 || intervalMs === null) {
    return {
      valid: false, errors, requestedStartTime, requestedEndTime,
      effectiveEndTime: Math.min(requestedEndTime, asOfTime),
      firstExpectedOpenTime: null, lastExpectedOpenTime: null,
      expectedCount: 0, receivedCount: candles.length,
      missingOpenTimes: [], unexpectedOpenTimes: []
    };
  }

  const effectiveEndTime = Math.min(requestedEndTime, asOfTime);
  const offset = intervalAlignmentOffset(interval);
  const firstExpectedOpenTime =
    offset + Math.ceil((requestedStartTime - offset) / intervalMs) * intervalMs;
  const lastExpectedOpenTime =
    offset + Math.floor((effectiveEndTime - intervalMs - offset) / intervalMs) * intervalMs;
  const expectedCount = lastExpectedOpenTime < firstExpectedOpenTime
    ? 0
    : Math.floor((lastExpectedOpenTime - firstExpectedOpenTime) / intervalMs) + 1;

  const received = new Set(candles.map(candle => candle.openTime));
  const missingOpenTimes: number[] = [];
  for (let openTime = firstExpectedOpenTime;
       expectedCount > 0 && openTime <= lastExpectedOpenTime;
       openTime += intervalMs) {
    if (!received.has(openTime)) missingOpenTimes.push(openTime);
  }

  const expected = new Set<number>();
  for (let openTime = firstExpectedOpenTime;
       expectedCount > 0 && openTime <= lastExpectedOpenTime;
       openTime += intervalMs) {
    expected.add(openTime);
  }
  const unexpectedOpenTimes = [...received]
    .filter(openTime => !expected.has(openTime))
    .sort((a, b) => a - b);

  if (missingOpenTimes.length > 0) errors.push('requested range is missing completed candle intervals');
  if (unexpectedOpenTimes.length > 0) errors.push('series contains candles outside the requested completed range');

  return {
    valid: errors.length === 0,
    errors,
    requestedStartTime,
    requestedEndTime,
    effectiveEndTime,
    firstExpectedOpenTime: expectedCount > 0 ? firstExpectedOpenTime : null,
    lastExpectedOpenTime: expectedCount > 0 ? lastExpectedOpenTime : null,
    expectedCount,
    receivedCount: candles.length,
    missingOpenTimes,
    unexpectedOpenTimes
  };
}

/** Audits a complete series without silently repairing, deduplicating or discarding input. */
export function auditCandleSeries(candles: CanonicalCandle[]): CandleSeriesQuality {
  const errors: string[] = [];
  const duplicates = new Set<number>();
  const seen = new Set<number>();
  const validCandles: CanonicalCandle[] = [];

  if (candles.length === 0) errors.push('series is empty');

  for (const candle of candles) {
    const result = validateCanonicalCandle(candle);
    if (!result.valid) {
      errors.push(...result.errors.map(error => `${candle.openTime}: ${error}`));
      continue;
    }
    validCandles.push(candle);
    if (seen.has(candle.openTime)) duplicates.add(candle.openTime);
    seen.add(candle.openTime);
  }

  const sorted = [...validCandles].sort((a, b) => a.openTime - b.openTime);
  const missingIntervals: number[] = [];
  if (sorted.length > 0) {
    const first = sorted[0];
    const intervalMs = intervalToMilliseconds(first.interval);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].venue !== first.venue ||
          sorted[i].symbol !== first.symbol ||
          sorted[i].interval !== first.interval) {
        errors.push('series contains mixed venue, symbol or interval values');
        break;
      }
      const delta = sorted[i].openTime - sorted[i - 1].openTime;
      if (delta <= 0) continue;
      if (intervalMs !== null && delta > intervalMs && delta % intervalMs === 0) {
        for (let missing = sorted[i - 1].openTime + intervalMs;
             missing < sorted[i].openTime; missing += intervalMs) {
          missingIntervals.push(missing);
        }
      } else if (intervalMs !== null && delta !== intervalMs) {
        errors.push(`unexpected interval spacing between ${sorted[i - 1].openTime} and ${sorted[i].openTime}`);
      }
    }
  }
  if (duplicates.size > 0) errors.push('series contains duplicate openTime values');
  if (missingIntervals.length > 0) errors.push('series contains missing intervals');

  return {
    valid: errors.length === 0,
    errors,
    duplicateOpenTimes: [...duplicates].sort((a, b) => a - b),
    missingIntervals,
    receivedCount: candles.length,
    acceptedCount: new Set(validCandles.map(candle => candle.openTime)).size
  };
}
