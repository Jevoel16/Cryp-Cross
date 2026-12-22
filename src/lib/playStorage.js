const PLAY_KEY = /^cc:(?:grid|guest):(.+)$/;
const storageKey = (date) => `cc:grid:${date}`;
const guestKey = (date) => `cc:guest:${date}`;

// Per-browser draft of the grid, so a refresh doesn't lose typed letters.
export function readDraft(date) {
  try {
    return JSON.parse(localStorage.getItem(storageKey(date)));
  } catch {
    return null;
  }
}

// An empty grid is not worth keeping, so nothing is stored until a letter is typed.
export function writeDraft(date, rows) {
  try {
    if (!rows.some((row) => /[A-Z]/.test(row))) localStorage.removeItem(storageKey(date));
    else localStorage.setItem(storageKey(date), JSON.stringify(rows));
  } catch {
    // Storage blocked: the draft just won't survive a refresh.
  }
}

function removePlayKeys(shouldRemove) {
  try {
    for (const key of Object.keys(localStorage)) {
      const date = key.match(PLAY_KEY)?.[1];
      if (date && shouldRemove(date)) localStorage.removeItem(key);
    }
  } catch {
    // Storage blocked: there is nothing to remove.
  }
}

// Nothing reads a past day's letters or timer, so they go once a newer puzzle is open.
export const clearOlderPlay = (today) => removePlayKeys((date) => date < today);

// On logout, so the next person on this browser doesn't see the player's letters.
export const clearAllPlay = () => removePlayKeys(() => true);

// Guest solves are timed in this browser only; they never reach the server.
export function readGuestClock(date) {
  try {
    const saved = JSON.parse(localStorage.getItem(guestKey(date)));
    return saved && Number.isFinite(saved.startedAt) ? saved : null;
  } catch {
    return null;
  }
}

export function writeGuestClock(date, clock) {
  try {
    localStorage.setItem(guestKey(date), JSON.stringify(clock));
  } catch {
    // Storage blocked: the guest timer restarts on refresh.
  }
}
