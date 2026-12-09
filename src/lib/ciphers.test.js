import { describe, expect, test } from 'vitest';
import { applyKey, atbashDecode, caesarDecode, vigenereDecode, vigenereEncode } from './ciphers';

describe('cipher decoders', () => {
  test('caesar undoes a shift and keeps punctuation', () => {
    expect(caesarDecode('Nhytlua dvyu dopsl jvvrpun', 7)).toBe('Garment worn while cooking');
    expect(caesarDecode("Khoor, zruog! It's", 3)).toBe("Hello, world! Fq'p");
  });

  test('atbash is its own inverse', () => {
    expect(atbashDecode('Zg')).toBe('At');
    expect(atbashDecode(atbashDecode('Small nut'))).toBe('Small nut');
  });

  test('vigenere matches the classic example and needs a key', () => {
    expect(vigenereDecode('LXFOPV EF RNHR', 'lemon')).toBe('ATTACK AT DAWN');
    expect(vigenereDecode('abc', '')).toBeNull();
    expect(vigenereDecode('abc', '12')).toBeNull();
  });

  test('vigenere encode round-trips and needs a key', () => {
    expect(vigenereEncode('ATTACK AT DAWN', 'lemon')).toBe('LXFOPV EF RNHR');
    expect(vigenereDecode(vigenereEncode('Secret messages', 'KEY'), 'KEY')).toBe('Secret messages');
    expect(vigenereEncode('abc', '')).toBeNull();
  });

  test('applyKey shows only mapped letters and keeps case and punctuation', () => {
    expect(applyKey('Hvxivg, nvhh!', {})).toBe('______, ____!');
    expect(applyKey('Hvxivg', { H: 'S', V: 'E' })).toBe('Se__e_');
    const mirror = Object.fromEntries(
      [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c, i) => [c, String.fromCharCode(90 - i)]),
    );
    expect(applyKey('Hvxivg nvhhztvh', mirror)).toBe('Secret messages');
  });

  test('a negative Caesar shift encodes, as CipherLine uses it', () => {
    expect(caesarDecode('This page does not exist.', -3)).toBe('Wklv sdjh grhv qrw halvw.');
    expect(caesarDecode(caesarDecode('Nobody yet.', -3), 3)).toBe('Nobody yet.');
  });
});
