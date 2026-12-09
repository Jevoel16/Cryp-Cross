import { useRef } from 'react';

// One box per distinct letter in the clue; the key itself is shared by every clue.
export default function AtbashKey({ text, value, onChange }) {
  const letters = [...new Set(text.toUpperCase().replace(/[^A-Z]/g, ''))].sort();
  const boxes = useRef([]);
  const mapped = Object.keys(value).length;

  const focusBox = (i) => boxes.current[i]?.focus();

  // Functional update, so fast typing never builds on a stale key.
  const set = (cipher, plain, i) => {
    onChange((prev) => {
      const next = { ...prev };
      if (plain) next[cipher] = plain;
      else delete next[cipher];
      return next;
    });
    if (plain) focusBox(i + 1);
  };

  return (
    <fieldset className="atbash-key">
      <legend>Your mirror key</legend>
      <div className="key-boxes">
        {letters.map((cipher, i) => (
          <label key={cipher} className="key-box">
            <span className="key-cipher" aria-hidden="true">
              {cipher}
            </span>
            <input
              ref={(el) => {
                boxes.current[i] = el;
              }}
              value={value[cipher] ?? ''}
              aria-label={`Plain letter for cipher ${cipher}`}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck="false"
              inputMode="text"
              onChange={(e) => {
                const typed = e.target.value.toUpperCase().replace(/[^A-Z]/g, '');
                set(cipher, typed.slice(-1), i);
              }}
              onKeyDown={(e) => {
                const back = e.key === 'ArrowLeft' || (e.key === 'Backspace' && !value[cipher]);
                if (!back && e.key !== 'ArrowRight') return;
                // Stops the Backspace from also deleting the letter in the box it moves to.
                e.preventDefault();
                focusBox(back ? i - 1 : i + 1);
              }}
              onFocus={(e) => e.target.select()}
            />
          </label>
        ))}
      </div>
      <p className="key-count">
        {mapped} of 26 letters mapped
        {mapped > 0 && (
          <>
            {' · '}
            <button type="button" className="link-btn" onClick={() => onChange({})}>
              Clear key
            </button>
          </>
        )}
      </p>
    </fieldset>
  );
}
