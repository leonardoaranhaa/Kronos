import test from 'node:test';
import assert from 'node:assert/strict';
import { auditCandleCoverage, auditCandleSeries, validateCanonicalCandle } from '../server/candle-validation';
import { CanonicalCandle } from '../shared/types';

const intervalMs = 60_000;
const candle = (openTime: number): CanonicalCandle => ({
  venue: 'binance', symbol: 'BTCUSDT', interval: '1m',
  openTime, closeTime: openTime + intervalMs - 1,
  open: 100, high: 105, low: 98, close: 102, volume: 1.25,
  source: 'historical', ingestedAt: openTime + intervalMs
});

test('accepts a structurally valid canonical candle', () => {
  assert.deepEqual(validateCanonicalCandle(candle(intervalMs)), { valid: true, errors: [] });
});

test('rejects impossible OHLC relationships and negative volume', () => {
  const result = validateCanonicalCandle({ ...candle(intervalMs), high: 99, low: 101, volume: -1 });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.includes('high')));
  assert.ok(result.errors.some(error => error.includes('low')));
  assert.ok(result.errors.some(error => error.includes('volume')));
});

test('rejects an empty series', () => {
  const result = auditCandleSeries([]);
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes('series is empty'));
  assert.equal(result.receivedCount, 0);
  assert.equal(result.acceptedCount, 0);
});

test('reports duplicate timestamps', () => {
  const result = auditCandleSeries([candle(intervalMs), candle(intervalMs)]);
  assert.equal(result.valid, false);
  assert.deepEqual(result.duplicateOpenTimes, [intervalMs]);
  assert.equal(result.receivedCount, 2);
});

test('reports missing intervals', () => {
  const result = auditCandleSeries([candle(intervalMs), candle(intervalMs * 3)]);
  assert.equal(result.valid, false);
  assert.deepEqual(result.missingIntervals, [intervalMs * 2]);
});

test('rejects mixed symbols in one series', () => {
  const result = auditCandleSeries([candle(intervalMs), { ...candle(intervalMs * 2), symbol: 'ETHUSDT' }]);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.includes('mixed venue, symbol or interval')));
});

test('rejects close time inconsistent with interval semantics', () => {
  const result = validateCanonicalCandle({ ...candle(intervalMs), closeTime: intervalMs * 2 });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.includes('inclusive interval boundary')));
});

test('coverage detects a missing first candle in the requested range', () => {
  const result = auditCandleCoverage(
    [candle(intervalMs), candle(intervalMs * 2)],
    0, intervalMs * 3, '1m', intervalMs * 3
  );
  assert.equal(result.valid, false);
  assert.deepEqual(result.missingOpenTimes, [0]);
  assert.equal(result.expectedCount, 3);
});

test('coverage detects a missing final completed candle', () => {
  const result = auditCandleCoverage(
    [candle(0), candle(intervalMs)],
    0, intervalMs * 3, '1m', intervalMs * 3
  );
  assert.equal(result.valid, false);
  assert.deepEqual(result.missingOpenTimes, [intervalMs * 2]);
});

test('coverage accepts a complete requested interval', () => {
  const result = auditCandleCoverage(
    [candle(0), candle(intervalMs), candle(intervalMs * 2)],
    0, intervalMs * 3, '1m', intervalMs * 3
  );
  assert.equal(result.valid, true);
  assert.equal(result.expectedCount, 3);
  assert.deepEqual(result.missingOpenTimes, []);
});

test('coverage excludes a candle that has not closed as of the audit time', () => {
  const result = auditCandleCoverage(
    [candle(0)],
    0, intervalMs * 2, '1m', intervalMs + 30_000
  );
  assert.equal(result.valid, true);
  assert.equal(result.expectedCount, 1);
  assert.equal(result.lastExpectedOpenTime, 0);
});

test('coverage rejects candles outside the requested completed range', () => {
  const result = auditCandleCoverage(
    [candle(0), candle(intervalMs * 2)],
    0, intervalMs * 2, '1m', intervalMs * 2
  );
  assert.equal(result.valid, false);
  assert.deepEqual(result.unexpectedOpenTimes, [intervalMs * 2]);
});


test('coverage honors the inclusive Binance endTime boundary after conversion to half-open range', () => {
  const inclusiveEndTime = intervalMs * 3 - 1;
  const result = auditCandleCoverage(
    [candle(0), candle(intervalMs), candle(intervalMs * 2)],
    0, inclusiveEndTime + 1, '1m', inclusiveEndTime + 1
  );
  assert.equal(result.valid, true);
  assert.equal(result.expectedCount, 3);
  assert.equal(result.lastExpectedOpenTime, intervalMs * 2);
});

test('coverage rounds an unaligned start forward to the first candle open inside the range', () => {
  const result = auditCandleCoverage(
    [candle(intervalMs)],
    30_000, intervalMs * 2, '1m', intervalMs * 2
  );
  assert.equal(result.valid, true);
  assert.equal(result.expectedCount, 1);
  assert.equal(result.firstExpectedOpenTime, intervalMs);
});

test('coverage aligns weekly candles to Monday 00:00 UTC', () => {
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  const mondayOffset = 4 * 24 * 60 * 60 * 1000;
  const weeklyCandle = (openTime: number): CanonicalCandle => ({
    venue: 'binance', symbol: 'BTCUSDT', interval: '1w',
    openTime, closeTime: openTime + weekMs - 1,
    open: 100, high: 105, low: 98, close: 102, volume: 1.25,
    source: 'historical', ingestedAt: openTime + weekMs
  });
  const result = auditCandleCoverage(
    [weeklyCandle(mondayOffset), weeklyCandle(mondayOffset + weekMs)],
    mondayOffset, mondayOffset + 2 * weekMs, '1w', mondayOffset + 2 * weekMs
  );
  assert.equal(result.valid, true);
  assert.equal(result.expectedCount, 2);
});
