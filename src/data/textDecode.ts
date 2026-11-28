/**
 * FR-302: a saved Copilot answer or pack file in the encodings Windows tools write. UTF-8 (with or without BOM) is the
 * norm; Windows PowerShell 5.1 `Out-File`/`>` writes UTF-16LE; Notepad's "ANSI" on Japanese Windows is Shift_JIS.
 * Reading those as UTF-8 turned the file into unreadable text (audit 2026-11-28, D-60).
 */
export type TextEncodingName = 'utf-8' | 'utf-16le' | 'utf-16be' | 'shift_jis';

const decode = (encoding: string, bytes: Uint8Array, fatal = true) => new TextDecoder(encoding, { fatal }).decode(bytes);

/** NUL bytes in every other position mark UTF-16 text without a byte order mark. */
function utf16Without(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  const n = Math.min(bytes.length - (bytes.length % 2), 4096);
  if (n < 4) return null;
  let even = 0;
  let odd = 0;
  for (let i = 0; i < n; i += 2) {
    if (bytes[i] === 0) even++;
    if (bytes[i + 1] === 0) odd++;
  }
  const pairs = n / 2;
  if (odd / pairs > 0.3 && even / pairs < 0.05) return 'utf-16le';
  if (even / pairs > 0.3 && odd / pairs < 0.05) return 'utf-16be';
  return null;
}

export function decodeText(bytes: Uint8Array): { text: string; encoding: TextEncodingName } {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return { text: decode('utf-8', bytes.subarray(3), false), encoding: 'utf-8' };
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: decode('utf-16le', bytes.subarray(2), false), encoding: 'utf-16le' };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { text: decode('utf-16be', bytes.subarray(2), false), encoding: 'utf-16be' };
  const utf16 = utf16Without(bytes);
  if (utf16) return { text: decode(utf16, bytes, false), encoding: utf16 };
  try {
    return { text: decode('utf-8', bytes), encoding: 'utf-8' };
  } catch {
    try {
      return { text: decode('shift_jis', bytes), encoding: 'shift_jis' };
    } catch {
      return { text: decode('utf-8', bytes, false), encoding: 'utf-8' };
    }
  }
}
