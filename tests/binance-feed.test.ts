import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { MarketFeed, parseBinanceKline } from '../server/market-feed';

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

class FakeSocket extends EventEmitter {
  close(): void { /* Tests control close events explicitly. */ }
}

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

test('ignores late events from a stopped socket after a restart', () => {
  const sockets: FakeSocket[] = [];
  const feed = new MarketFeed('binance', () => {
    const socket = new FakeSocket();
    sockets.push(socket);
    return socket;
  });
  const received: unknown[] = [];
  feed.on('candle', candle => received.push(candle));

  feed.start();
  const first = sockets[0];
  first.emit('open');
  assert.equal(feed.getStatus(), 'connected');

  feed.stop();
  assert.equal(feed.getStatus(), 'stopped');
  feed.start();
  const second = sockets[1];
  second.emit('open');
  assert.equal(feed.getStatus(), 'connected');

  // A delayed close/message from the previous connection must not affect the new one.
  first.emit('close');
  first.emit('message', JSON.stringify(closed));
  assert.equal(feed.getStatus(), 'connected');
  assert.equal(received.length, 0);

  second.emit('message', JSON.stringify(closed));
  assert.equal(received.length, 1);
  feed.stop();
});

test('start is idempotent while the feed is already running', () => {
  const sockets: FakeSocket[] = [];
  const feed = new MarketFeed('binance', () => {
    const socket = new FakeSocket();
    sockets.push(socket);
    return socket;
  });
  feed.start();
  feed.start();
  assert.equal(sockets.length, 1);
  feed.stop();
});
