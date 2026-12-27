/** The parts of node:crypto that the booking code uses. The hashes are real, so signed links cannot be forged here either. */
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";

type Encoding = "utf8" | "hex" | "base64url";

/** What is left of Buffer: bytes that can turn themselves into text. */
class Bytes extends Uint8Array {
  static wrap(bytes: Iterable<number>) {
    return Object.setPrototypeOf(Uint8Array.from(bytes), Bytes.prototype) as Bytes;
  }
  static read(text: string, encoding: Encoding = "utf8") {
    if (encoding === "utf8") return Bytes.wrap(new TextEncoder().encode(text));
    return Bytes.wrap(Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0)));
  }
  toString(encoding: Encoding = "utf8") {
    if (encoding === "utf8") return new TextDecoder().decode(this);
    if (encoding === "hex") return Array.from(this, (b) => b.toString(16).padStart(2, "0")).join("");
    return btoa(String.fromCharCode(...this)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  }
}

// the code uses Node's global Buffer for the same three encodings
Object.assign(globalThis, { Buffer: { from: Bytes.read } });

export function createHmac(_algorithm: "sha256", key: string) {
  const mac = hmac.create(sha256, new TextEncoder().encode(key));
  return {
    update(text: string) {
      mac.update(new TextEncoder().encode(text));
      return this;
    },
    digest: (encoding: Encoding) => Bytes.wrap(mac.digest()).toString(encoding),
  };
}

export function randomInt(min: number, max?: number) {
  const [from, to] = max === undefined ? [0, min] : [min, max];
  return from + Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * (to - from));
}

export function timingSafeEqual(a: Uint8Array, b: Uint8Array) {
  return a.reduce((difference, byte, i) => difference | (byte ^ b[i]), a.length ^ b.length) === 0;
}
