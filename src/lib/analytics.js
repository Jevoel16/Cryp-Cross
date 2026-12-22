// True when the browser sends Global Privacy Control or Do Not Track.
const optedOut = () => navigator.globalPrivacyControl === true || navigator.doNotTrack === '1';

// Page counts only: nothing for visitors who opted out, and never a query string or hash.
export function filterAnalytics(event) {
  if (optedOut()) return null;
  const { origin, pathname } = new URL(event.url);
  return { ...event, url: origin + pathname };
}
