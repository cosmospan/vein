import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
let create
// A geometry-only session may never need a native font or bitmap.
export function createCanvas(width, height) {
  create ??= require('@napi-rs/canvas').createCanvas
  return create(width, height)
}
