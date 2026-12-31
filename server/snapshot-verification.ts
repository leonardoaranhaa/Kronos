import { CanonicalCandle } from '../shared/types';
import { auditCandleSeries } from './candle-validation';
import { sha256Content } from './binance-import-core';

export interface SnapshotManifestIntegrityInput {
  rawSha256: string;
  normalizedSha256: string;
  candleCount: number;
  pageCount: number;
}

export interface SnapshotIntegrityResult {
  valid: boolean;
  errors: string[];
  rawHashValid: boolean;
  normalizedHashValid: boolean;
  rawPageCount: number;
  normalizedCandleCount: number;
  qualityValid: boolean;
}

/**
 * Independently verifies the persisted JSONL contents against manifest hashes,
 * record counts and canonical candle quality. Does not modify either snapshot.
 */
export function verifySnapshotIntegrity(
  manifest: SnapshotManifestIntegrityInput,
  rawContent: string,
  normalizedContent: string
): SnapshotIntegrityResult {
  const errors: string[] = [];
  const rawHashValid = sha256Content(rawContent) === manifest.rawSha256;
  const normalizedHashValid = sha256Content(normalizedContent) === manifest.normalizedSha256;
  if (!rawHashValid) errors.push('raw snapshot SHA-256 does not match manifest');
  if (!normalizedHashValid) errors.push('normalized snapshot SHA-256 does not match manifest');

  const rawLines = rawContent.split('\n').filter(line => line.length > 0);
  const normalizedLines = normalizedContent.split('\n').filter(line => line.length > 0);
  const rawPages: unknown[] = [];
  const candles: CanonicalCandle[] = [];

  for (let index = 0; index < rawLines.length; index += 1) {
    try {
      const page: unknown = JSON.parse(rawLines[index]);
      if (!page || typeof page !== 'object' || !('rows' in page) ||
          !Array.isArray((page as { rows: unknown }).rows)) {
        errors.push(`raw snapshot line ${index + 1} is not a page with rows`);
      } else {
        rawPages.push(page);
      }
    } catch {
      errors.push(`raw snapshot line ${index + 1} is not valid JSON`);
    }
  }

  for (let index = 0; index < normalizedLines.length; index += 1) {
    try {
      candles.push(JSON.parse(normalizedLines[index]) as CanonicalCandle);
    } catch {
      errors.push(`normalized snapshot line ${index + 1} is not valid JSON`);
    }
  }

  if (rawPages.length !== manifest.pageCount) {
    errors.push('raw snapshot page count does not match manifest');
  }
  if (candles.length !== manifest.candleCount) {
    errors.push('normalized snapshot candle count does not match manifest');
  }

  const quality = auditCandleSeries(candles);
  if (!quality.valid) errors.push(...quality.errors.map(error => `normalized snapshot: ${error}`));

  return {
    valid: errors.length === 0,
    errors,
    rawHashValid,
    normalizedHashValid,
    rawPageCount: rawPages.length,
    normalizedCandleCount: candles.length,
    qualityValid: quality.valid
  };
}
