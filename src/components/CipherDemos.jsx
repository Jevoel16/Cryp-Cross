import { useState } from 'react';
import { atbashDecode, caesarDecode, vigenereEncode } from '../lib/ciphers';

// The same plain clue goes through all three ciphers, so readers can compare them.
const DEMO_CLUE = 'Secret messages';
const ALPHABET = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

// The plain clue as grid cells, the way it would sit in a crossword.
export function PlainClue() {
  return (
    <figure className="demo-clue">
      <figcaption>
        The clue <q>{DEMO_CLUE}</q>, answer <strong>CODES</strong>
      </figcaption>
      <div className="crossword-grid" style={{ '--cols': 5 }} aria-hidden="true">
        {[...'CODES'].map((letter, i) => (
          <span key={i} className="cell">
            {i === 0 && <span className="cell-number">1</span>}
            <span className="cell-letter">{letter}</span>
          </span>
        ))}
      </div>
    </figure>
  );
}

// Plain letter over cipher letter, one column per pair; wraps on narrow screens.
function LetterStrip({ pairs, label }) {
  return (
    <ul className="letter-strip" aria-label={label}>
      {pairs.map(([plain, cipher]) => (
        <li key={plain} className="letter-pair">
          <span className="pair-plain">{plain}</span>
          <span className="pair-cipher cipher-text">{cipher}</span>
        </li>
      ))}
    </ul>
  );
}

function Encoded({ children }) {
  return (
    <p className="demo-output">
      <span className="demo-label">The clue becomes</span>
      <code className="cipher-text">{children}</code>
    </p>
  );
}

export function CaesarDemo() {
  const [shift, setShift] = useState(3);
  const pairs = ALPHABET.map((letter) => [letter, caesarDecode(letter, -shift)]);
  return (
    <article className="cipher-demo" aria-labelledby="demo-caesar">
      <h3 id="demo-caesar">Caesar shift</h3>
      <p>Every letter slides the same number of places down the alphabet. There are only 25 shifts to try.</p>
      <div className="form-group">
        <label htmlFor="demo-shift">Shift by {shift}</label>
        <input
          id="demo-shift"
          type="range"
          min="1"
          max="25"
          value={shift}
          onChange={(e) => setShift(Number(e.target.value))}
        />
      </div>
      <LetterStrip pairs={pairs} label={`Alphabet shifted by ${shift}`} />
      <Encoded>{caesarDecode(DEMO_CLUE, -shift)}</Encoded>
    </article>
  );
}

export function AtbashDemo() {
  const pairs = ALPHABET.slice(0, 13).map((letter) => [letter, atbashDecode(letter)]);
  return (
    <article className="cipher-demo" aria-labelledby="demo-atbash">
      <h3 id="demo-atbash">Atbash</h3>
      <p>
        The alphabet folds in half: A swaps with Z, B with Y, all the way to M and N. It works both ways, so on an
        Atbash day you fill in the mirror key yourself and watch the clue appear.
      </p>
      <LetterStrip pairs={pairs} label="Atbash mirror, A to M over Z to N" />
      <Encoded>{atbashDecode(DEMO_CLUE)}</Encoded>
    </article>
  );
}

export function VigenereDemo() {
  const [keyword, setKeyword] = useState('KEY');
  const words = keyword ? DEMO_CLUE.split(' ') : [];
  // The key advances on letters only, so the index carries across words.
  let index = 0;
  const columns = words.map((word) =>
    [...word.toUpperCase()].map((plain) => {
      const keyLetter = keyword[index % keyword.length];
      const shift = keyLetter.charCodeAt(0) - 65;
      index += 1;
      return { plain, keyLetter, shift, cipher: caesarDecode(plain, -shift) };
    }),
  );

  return (
    <article className="cipher-demo" aria-labelledby="demo-vigenere">
      <h3 id="demo-vigenere">Vigenère</h3>
      <p>
        A keyword repeats under the clue, and each key letter sets its own shift (A = 0, B = 1 …). The keyword is the
        answer to a plain-text key clue, so you solve that first.
      </p>
      <div className="form-group demo-keyword">
        <label htmlFor="demo-keyword">Keyword</label>
        <input
          id="demo-keyword"
          value={keyword}
          maxLength={10}
          autoComplete="off"
          spellCheck="false"
          onChange={(e) => setKeyword(e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase())}
        />
      </div>
      {keyword ? (
        <>
          <div className="vigenere-table" role="img" aria-label={`${DEMO_CLUE} encrypted with the keyword ${keyword}`}>
            <div className="vigenere-col vigenere-rows" aria-hidden="true">
              <span>Clue</span>
              <span>Key</span>
              <span>Shift</span>
              <span>Out</span>
            </div>
            {columns.map((word, w) => (
              <div key={w} className="vigenere-word">
                {word.map((col, i) => (
                  <div key={i} className="vigenere-col">
                    <span className="pair-plain">{col.plain}</span>
                    <span className="vigenere-key">{col.keyLetter}</span>
                    <span className="vigenere-shift">+{col.shift}</span>
                    <span className="pair-cipher cipher-text">{col.cipher}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <Encoded>{vigenereEncode(DEMO_CLUE, keyword)}</Encoded>
        </>
      ) : (
        <p className="demo-output">Type a keyword to see the shifts.</p>
      )}
    </article>
  );
}
