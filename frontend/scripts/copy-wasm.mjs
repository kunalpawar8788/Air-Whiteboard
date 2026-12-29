// Serve MediaPipe's WebAssembly files from this site, at the installed version.
import { cpSync, mkdirSync } from 'node:fs'

const from = new URL('../node_modules/@mediapipe/tasks-vision/wasm/', import.meta.url)
const to = new URL('../public/wasm/', import.meta.url)
mkdirSync(to, { recursive: true })
for (const file of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  cpSync(new URL(file, from), new URL(file, to))
}
