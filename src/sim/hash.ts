// xxHash64 of a string's UTF-8 bytes, as 16 lowercase hex digits. Ours, not a library's, because
// every line that can change a state hash lives in sim/ (AGENTS.md §13).

const PRIME_1 = 11400714785074694791n;
const PRIME_2 = 14029467366897019727n;
const PRIME_3 = 1609587929392839161n;
const PRIME_4 = 9650029242287828579n;
const PRIME_5 = 2870177450012600261n;
const MASK_64 = (1n << 64n) - 1n;

function rotateLeft(value: bigint, bits: bigint): bigint {
  return ((value << bits) | (value >> (64n - bits))) & MASK_64;
}

function round(accumulator: bigint, input: bigint): bigint {
  const mixed = (accumulator + input * PRIME_2) & MASK_64;
  return (rotateLeft(mixed, 31n) * PRIME_1) & MASK_64;
}

function mergeRound(hash: bigint, value: bigint): bigint {
  const merged = hash ^ round(0n, value);
  return (merged * PRIME_1 + PRIME_4) & MASK_64;
}

function readLittleEndian(bytes: Uint8Array, offset: number, length: number): bigint {
  let value = 0n;
  for (let index = length - 1; index >= 0; index--) {
    value = (value << 8n) | BigInt(bytes[offset + index]);
  }
  return value;
}

function avalanche(input: bigint): bigint {
  let hash = input;
  hash ^= hash >> 33n;
  hash = (hash * PRIME_2) & MASK_64;
  hash ^= hash >> 29n;
  hash = (hash * PRIME_3) & MASK_64;
  hash ^= hash >> 32n;
  return hash;
}

/** UTF-8 bytes of a string, without TextEncoder, so the sim needs nothing from the platform. */
export function utf8(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return Uint8Array.from(bytes);
}

/** xxHash64 (seed 0) of the bytes, as a bigint. */
export function xxhash64(bytes: Uint8Array): bigint {
  const length = bytes.length;
  let offset = 0;
  let hash: bigint;
  if (length >= 32) {
    let lane1 = (PRIME_1 + PRIME_2) & MASK_64;
    let lane2 = PRIME_2;
    let lane3 = 0n;
    let lane4 = (MASK_64 + 1n - PRIME_1) & MASK_64;
    while (offset <= length - 32) {
      lane1 = round(lane1, readLittleEndian(bytes, offset, 8));
      lane2 = round(lane2, readLittleEndian(bytes, offset + 8, 8));
      lane3 = round(lane3, readLittleEndian(bytes, offset + 16, 8));
      lane4 = round(lane4, readLittleEndian(bytes, offset + 24, 8));
      offset += 32;
    }
    hash =
      (rotateLeft(lane1, 1n) +
        rotateLeft(lane2, 7n) +
        rotateLeft(lane3, 12n) +
        rotateLeft(lane4, 18n)) &
      MASK_64;
    hash = mergeRound(hash, lane1);
    hash = mergeRound(hash, lane2);
    hash = mergeRound(hash, lane3);
    hash = mergeRound(hash, lane4);
  } else {
    hash = PRIME_5;
  }
  hash = (hash + BigInt(length)) & MASK_64;
  while (offset + 8 <= length) {
    hash ^= round(0n, readLittleEndian(bytes, offset, 8));
    hash = (rotateLeft(hash, 27n) * PRIME_1 + PRIME_4) & MASK_64;
    offset += 8;
  }
  if (offset + 4 <= length) {
    hash ^= (readLittleEndian(bytes, offset, 4) * PRIME_1) & MASK_64;
    hash = (rotateLeft(hash, 23n) * PRIME_2 + PRIME_3) & MASK_64;
    offset += 4;
  }
  while (offset < length) {
    hash ^= (BigInt(bytes[offset]) * PRIME_5) & MASK_64;
    hash = (rotateLeft(hash, 11n) * PRIME_1) & MASK_64;
    offset += 1;
  }
  return avalanche(hash);
}

/** xxHash64 of a string as 16 hex digits. */
export function hashText(text: string): string {
  return xxhash64(utf8(text)).toString(16).padStart(16, '0');
}
