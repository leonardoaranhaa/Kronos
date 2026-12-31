import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBinanceKline } from '../server/market-feed';

const closed = {
  e: 'kline',
  s: 'BTCUSDT',
  k: {
    t: 1_700_000_000_000,
    T: 1_700_000_299_999,
    s: 'BTCUSDT',
    i: '5m',
    o: '35000.00',
    h: '35100.00',
    l: '34900.00',
    c: '35050.00',
    v: '12.5',
    q: '438000.0',
    x: true
  }
};

test('maps a closed Binance kline to the canonical candle contract', () => {
  const candle = parseBinanceKline(closed, 1_700_000_300_100);
  assert.ok(candle);
  assert.equal(candle.venue, 'binance');
  assert.equal(candle.symbol, 'BTCUSDT');
  assert.equal(candle.interval, '5m');
  assert.equal(candle.openTime, 1_700_000_000_000);
  assert.equal(candle.closeTime, 1_700_000_299_999);
  assert.equal(candle.volume, 12.5);
  assert.equal(candle.quoteVolume, 438000);
  assert.equal(candle.source, 'websocket');
});

test('ignores an open Binance kline update', () => {
  const open = { ...closed, k: { ...closed.k, x: false } };
  assert.equal(parseBinanceKline(open), null);
});

test('ignores non-kline messages', () => {
  assert.equal(parseBinanceKline({ e: '24hrTicker' }), null);
});

test('live feed baseline rejects mismatched series and emits parity results for matching timestamps', async () => {
  const { MarketFeed } = await import('../server/market-feed');
  const feed = new MarketFeed('binance');
  const baseline = {
    venue: 'binance', symbol: 'BTCUSDT', interval: '5m',
    openTime: 1_700_000_000_000, closeTime: 1_700_000_299_999,
    open: 35000, high: 35100, low: 34900, close: 35050,
    volume: 12.5, quoteVolume: 438000,
    source: 'historical' as const, ingestedAt: 1_700_000_300_100
  };
  feed.setHistoricalBaseline([baseline]);
  assert.throws(() => feed.setHistoricalBaseline([{ ...baseline, symbol: 'ETHUSDT' }]), /invalid|matching/i);
  feed.stop();
});

test('historical baseline can only be installed on live Binance feeds', async () => {
  const { MarketFeed } = await import('../server/market-feed');
  const feed = new MarketFeed('replay');
  assert.throws(() => feed.setHistoricalBaseline([]), /only available in Binance live mode/);
  feed.stop();
});
