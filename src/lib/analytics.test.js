import { afterEach, describe, expect, it, vi } from 'vitest';
import { filterAnalytics } from './analytics';

const event = (url) => ({ type: 'pageview', url });

afterEach(() => vi.unstubAllGlobals());

describe('filterAnalytics', () => {
  it('keeps the page and drops the query string and hash', () => {
    vi.stubGlobal('navigator', { doNotTrack: null });
    expect(filterAnalytics(event('https://x.test/login?oauth=failed#a'))).toEqual(event('https://x.test/login'));
    expect(filterAnalytics(event('https://x.test/'))).toEqual(event('https://x.test/'));
  });

  it('sends nothing with Global Privacy Control or Do Not Track on', () => {
    vi.stubGlobal('navigator', { globalPrivacyControl: true });
    expect(filterAnalytics(event('https://x.test/play'))).toBeNull();
    vi.stubGlobal('navigator', { doNotTrack: '1' });
    expect(filterAnalytics(event('https://x.test/play'))).toBeNull();
  });
});
