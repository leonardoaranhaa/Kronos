import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileCandleSources } from '../server/candle-reconciliation';
import { CanonicalCandle } from '../shared/types';

const intervalMs = 60_000;
const candle = (openTime: number, overrides: Partial<CanonicalCandle> = {}): CanonicalCandle => ({
  venue: 'binance', symbol: 'BTCUSDT', interval: '1m',
  openTime, closeTime: openTime + intervalMs - 1,
  open: 100, high: 105, low: 98, close: 102, volume: 1.25,
  source: 'historical', ingestedAt: openTime + intervalMs,
  ...overrides
});

test('reconciles identical historical and stream candles', () => {
  const result = reconcileCandleSources(
    [candle(0), candle(intervalMs)],
    [candle(0, { source: 'websocket' }), candle(intervalMs, { source: 'websocket' })]
  );
  assert.equal(result.valid, true);
  assert.deepEqual(result.missingFromStream, []);
  assert.deepEqual(result.missingFromHistorical, []);
  assert.deepEqual(result.mismatches, []);
});

test('reports candles missing from either source without repairing the input', () => {
  const historical = [candle(0), candle(intervalMs)];
  const stream = [candle(intervalMs, { source: 'websocket' }), candle(intervalMs * 2, { source: 'websocket' })];
  const result = reconcileCandleSources(historical, stream);
  assert.equal(result.valid, false);
  assert.deepEqual(result.missingFromStream, [0]);
  assert.deepEqual(result.missingFromHistorical, [intervalMs * 2]);
  assert.equal(historical.length, 2);
  assert.equal(stream.length, 2);
});

test('reports field-level value mismatches', () => {
  const result = reconcileCandleSources(
    [candle(0)],
    [candle(0, { source: 'websocket', close: 103, volume: 2 })]
  );
  assert.equal(result.valid, false);
  assert.deepEqual(result.mismatches, [{ openTime: 0, fields: ['close', 'volume'] }]);
});

test('reports duplicate candles in each source', () => {
  const result = reconcileCandleSources(
    [candle(0), candle(0)],
    [candle(0, { source: 'websocket' }), candle(0, { source: 'websocket' })]
  );
  assert.equal(result.valid, false);
  assert.deepEqual(result.duplicateHistorical, [0]);
  assert.deepEqual(result.duplicateStream, [0]);
});

test('rejects mixed instrument or interval inputs', () => {
  const result = reconcileCandleSources(
    [candle(0)],
    [candle(0, { source: 'websocket', symbol: 'ETHUSDT' })]
  );
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes('reconciliation contains mixed venue, symbol or interval values'));
});

test('does not treat source metadata or ingestion time as market-value mismatches', () => {
  const result = reconcileCandleSources(
    [candle(0, { source: 'historical', ingestedAt: 10 })],
    [candle(0, { source: 'websocket', ingestedAt: 20 })]
  );
  assert.equal(result.valid, true);
});

test('rejects out-of-order and structurally invalid source candles', () => {
  const result = reconcileCandleSources(
    [candle(intervalMs), candle(0)],
    [candle(0, { source: 'websocket', volume: -1 })]
  );
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes('historical series is not strictly chronological'));
  assert.ok(result.errors.some(error => error.includes('stream 0: volume cannot be negative')));
});
