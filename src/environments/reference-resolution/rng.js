/**
 * Deterministic randomness from a string key: SHA-256 in counter mode.
 *
 * Task generation is a pure function of its key. When the key holds a host secret, nobody
 * without the secret can regenerate a task, or search the seed space for one that matches what
 * they observed. A small non-cryptographic generator seeded with 32 bits gives neither.
 *
 * SHA-256 is implemented here, synchronously, because the same module runs in Node and in the
 * browser demo and `crypto.subtle` is asynchronous. A test pins it to `node:crypto`.
 *
 * @module environments/reference-resolution/rng
 */

const primes = []
let candidate = 2
while (primes.length < 64) {
  if (primes.every((p) => candidate % p)) primes.push(candidate)
  candidate += 1
}
const fraction = (x) => ((x - Math.floor(x)) * 2 ** 32) >>> 0
const H = primes.slice(0, 8).map((p) => fraction(Math.sqrt(p)))
const K = primes.map((p) => fraction(Math.cbrt(p)))

const rotate = (x, n) => (x >>> n) | (x << (32 - n))

/** @returns {Uint32Array} the digest of `text` (UTF-8) as eight words. */
export function sha256(text) {
  const bytes = new TextEncoder().encode(text)
  const words = new Uint32Array((((bytes.length + 8) >> 6) + 1) * 16)
  bytes.forEach((b, i) => (words[i >> 2] |= b << (24 - (i % 4) * 8)))
  words[bytes.length >> 2] |= 0x80 << (24 - (bytes.length % 4) * 8)
  words[words.length - 2] = Math.floor((bytes.length * 8) / 2 ** 32)
  words[words.length - 1] = (bytes.length * 8) >>> 0

  const state = Uint32Array.from(H)
  const w = new Uint32Array(64)
  for (let block = 0; block < words.length; block += 16) {
    w.set(words.subarray(block, block + 16))
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotate(w[i - 15], 7) ^ rotate(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotate(w[i - 2], 17) ^ rotate(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = w[i - 16] + s0 + w[i - 7] + s1
    }
    let [a, b, c, d, e, f, g, h] = state
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)
      const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0
      const S0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)
      const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) >>> 0
      h = g
      g = f
      f = e
      e = (d + t1) >>> 0
      d = c
      c = b
      b = a
      a = (t1 + t2) >>> 0
    }
    ;[a, b, c, d, e, f, g, h].forEach((v, i) => (state[i] += v))
  }
  return state
}

export const sha256Hex = (text) => Array.from(sha256(text), (w) => w.toString(16).padStart(8, '0')).join('')

/** @param {string} key */
export function createRng(key) {
  let counter = 0
  let block = new Uint32Array(0)
  let used = 0
  const next = () => {
    if (used === block.length) {
      block = sha256(`${key}\n${counter}`)
      counter += 1
      used = 0
    }
    const word = block[used]
    used += 1
    return word / 4294967296
  }
  next.int = (n) => Math.floor(next() * n)
  next.pick = (items) => items[next.int(items.length)]
  next.shuffle = (items) => {
    const out = [...items]
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = next.int(i + 1)
      ;[out[i], out[j]] = [out[j], out[i]]
    }
    return out
  }
  return next
}
