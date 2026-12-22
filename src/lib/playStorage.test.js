import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAllPlay, clearOlderPlay, readDraft, readGuestClock, writeDraft, writeGuestClock } from './playStorage';

const DAY = '2026-11-12';
let store;

beforeEach(() => {
  store = new Map();
  // Like the browser's: stored keys are own properties, the methods are not.
  const methods = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: (key) => store.delete(key),
  };
  vi.stubGlobal(
    'localStorage',
    new Proxy(methods, {
      ownKeys: () => [...store.keys()],
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe('grid draft', () => {
  it('reads back what was written, per day', () => {
    writeDraft(DAY, ['CAT', '  O']);
    expect(readDraft(DAY)).toEqual(['CAT', '  O']);
    expect(readDraft('2026-11-13')).toBeNull();
  });

  it('stores nothing until a letter is typed, and forgets a cleared grid', () => {
    writeDraft(DAY, ['# ', '  ']);
    expect(store.size).toBe(0);
    writeDraft(DAY, ['#A', '  ']);
    writeDraft(DAY, ['# ', '  ']);
    expect(store.size).toBe(0);
  });

  it('returns null for a corrupted draft', () => {
    store.set(`cc:grid:${DAY}`, '{not json');
    expect(readDraft(DAY)).toBeNull();
  });
});

describe('guest clock', () => {
  it('reads back a clock with a start time', () => {
    writeGuestClock(DAY, { startedAt: 1000, timeMs: 500 });
    expect(readGuestClock(DAY)).toEqual({ startedAt: 1000, timeMs: 500 });
  });

  it('rejects a clock without a numeric start time', () => {
    store.set(`cc:guest:${DAY}`, JSON.stringify({ startedAt: 'soon' }));
    expect(readGuestClock(DAY)).toBeNull();
  });
});

describe('clean-up', () => {
  beforeEach(() => {
    for (const day of ['2026-10-31', '2026-11-11', DAY]) {
      writeDraft(day, ['CAT']);
      writeGuestClock(day, { startedAt: 1000 });
    }
    store.set('theme', 'dark');
  });

  it('removes past days and keeps today and the theme', () => {
    clearOlderPlay(DAY);
    expect([...store.keys()].sort()).toEqual([`cc:grid:${DAY}`, `cc:guest:${DAY}`, 'theme']);
    expect(readDraft(DAY)).toEqual(['CAT']);
  });

  it('removes every day on logout and keeps the theme', () => {
    clearAllPlay();
    expect([...store.keys()]).toEqual(['theme']);
  });
});

it('blocked storage neither throws nor returns data', () => {
  const blocked = () => {
    throw new Error('blocked');
  };
  vi.stubGlobal('localStorage', new Proxy({}, { get: blocked, ownKeys: blocked }));
  expect(() => writeDraft(DAY, ['CAT'])).not.toThrow();
  expect(() => writeGuestClock(DAY, { startedAt: 1 })).not.toThrow();
  expect(readDraft(DAY)).toBeNull();
  expect(readGuestClock(DAY)).toBeNull();
  expect(() => clearOlderPlay(DAY)).not.toThrow();
});
