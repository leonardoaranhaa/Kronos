import test from 'node:test';
import assert from 'node:assert/strict';
import { CanonicalCandle } from '../shared/types';
import { sha256Content } from '../server/binance-import-core';
import { verifySnapshotIntegrity } from '../server/snapshot-verification';

function candle(openTime: number): CanonicalCandle {
  return {
    venue: 'binance', symbol: 'BTCUSDT', interval: '1m',
    openTime, closeTime: openTime + 59_999,
    open: 100, high: 102, low: 99, close: 101,
    volume: 2, quoteVolume: 202, source: 'historical', ingestedAt: 120_000
  };
}

function fixture() {
  const rawContent = JSON.stringify({ fetchedAt: 120_000, cursor: 0, rows: [[0, '100']] }) + '\n';
  const normalizedContent = [candle(0), candle(60_000)].map(item => JSON.stringify(item)).join('\n') + '\n';
  const manifest = {
    rawSha256: sha256Content(rawContent),
    normalizedSha256: sha256Content(normalizedContent),
    candleCount: 2,
    pageCount: 1
  };
  return { manifest, rawContent, normalizedContent };
}

test('verifies hashes, counts and canonical quality for an intact snapshot', () => {
  const input = fixture();
  const result = verifySnapshotIntegrity(input.manifest, input.rawContent, input.normalizedContent);
  assert.equal(result.valid, true);
  assert.equal(result.rawHashValid, true);
  assert.equal(result.normalizedHashValid, true);
  assert.equal(result.rawPageCount, 1);
  assert.equal(result.normalizedCandleCount, 2);
  assert.equal(result.qualityValid, true);
});

test('detects raw and normalized content tampering through hashes', () => {
  const input = fixture();
  const result = verifySnapshotIntegrity(
    input.manifest,
    input.rawContent + '{}\n',
    input.normalizedContent.replace('"close":101', '"close":100')
  );
  assert.equal(result.valid, false);
  assert.equal(result.rawHashValid, false);
  assert.equal(result.normalizedHashValid, false);
});

test('detects manifest count mismatch and malformed JSONL', () => {
  const input = fixture();
  const result = verifySnapshotIntegrity(
    { ...input.manifest, pageCount: 3, candleCount: 4 },
    input.rawContent + 'not-json\n',
    input.normalizedContent + 'not-json\n'
  );
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.includes('page count')));
  assert.ok(result.errors.some(error => error.includes('candle count')));
  assert.ok(result.errors.some(error => error.includes('not valid JSON')));
});

test('detects structurally invalid normalized candles even when hash matches', () => {
  const input = fixture();
  const invalidContent = input.normalizedContent.replace('"volume":2', '"volume":-1');
  const result = verifySnapshotIntegrity(
    { ...input.manifest, normalizedSha256: sha256Content(invalidContent) },
    input.rawContent,
    invalidContent
  );
  assert.equal(result.normalizedHashValid, true);
  assert.equal(result.qualityValid, false);
  assert.equal(result.valid, false);
});
