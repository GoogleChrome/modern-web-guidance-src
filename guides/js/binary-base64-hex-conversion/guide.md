---
name: binary-base64-hex-conversion
description: Convert binary byte buffers directly to and from Base64, Base64URL, and hexadecimal strings without intermediate string conversions or manual byte loops.
draft: stub
web-feature-ids:
  - uint8array-base64-hex
---

# Binary Base64 and Hex Conversion

## Notes for guide authors

- **Core guidance**: Use `Uint8Array.fromBase64()` / `.toBase64()` and `Uint8Array.fromHex()` / `.toHex()` directly on byte buffers instead of `atob()`/`btoa()` with `String.fromCharCode` / `.charCodeAt()` loops or custom hex parsers.
- **Performance rationale**: Explain that the native `Uint8Array` methods use engine-level SIMD implementations (such as `simdutf` in V8) and operate directly on bytes, avoiding both scalar byte loops and intermediate UTF-16 string allocations.
- **Base64URL & `lastChunkHandling` options**: Cover `{ alphabet: 'base64url', omitPadding: true }` instead of `.replace()` regexes, and note that `lastChunkHandling: 'strict'` requires `=` padding (so unpadded `base64url` tokens should keep the default `'loose'` mode).
- **In-place & streaming decode**: Cover `setFromBase64()` and `setFromHex()` for decoding into pre-allocated buffers (`ArrayBuffer` / Wasm memory), plus `lastChunkHandling: 'stop-before-partial'` for streaming chunks.
- **Fallback**: For Baseline Widely Available targets, feature-detect with `'fromBase64' in Uint8Array` / `'toBase64' in Uint8Array.prototype` and fall back to a compact helper.

## Relationship to other guides

- Once published, add this guide to the `## Use-Case Guide Matrix` in `guides/js/js/guide.md` and update its `TextDecoder` note that currently references `btoa()` with chunked `String.fromCharCode`.
