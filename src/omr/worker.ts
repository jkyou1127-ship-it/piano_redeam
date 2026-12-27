/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm'
import type { OmrScore, PageData } from './assemble'
import type { Infer } from './detect'
import { readPage, readScore } from './recognize'

export type ToWorker =
  | { t: 'init'; model: ArrayBuffer; wasm: ArrayBuffer }
  | { t: 'page'; rgba: ArrayBuffer; w: number; h: number }
  | { t: 'score'; pages: PageData[] }
export type FromWorker =
  | { t: 'ready' }
  | { t: 'progress'; p: number }
  | { t: 'page'; page: PageData | null }
  | { t: 'score'; score: OmrScore }
  | { t: 'error'; message: string }

const post = (m: FromWorker, tr: Transferable[] = []) => self.postMessage(m, tr)
let session: ort.InferenceSession

const infer: Infer = async (data, h, w) => {
  const x = new ort.Tensor('float32', data, [1, 1, h, w])
  const { y } = await session.run({ x })
  const out = (y.data as Float32Array).slice()
  y.dispose(); x.dispose()
  return out
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data
  try {
    if (m.t === 'init') {
      ort.env.wasm.numThreads = 1 // WebView에는 SharedArrayBuffer가 없다. 병렬화는 워커 여러 개로 한다
      ort.env.wasm.wasmBinary = m.wasm
      session = await ort.InferenceSession.create(new Uint8Array(m.model), { executionProviders: ['wasm'] })
      post({ t: 'ready' })
    } else if (m.t === 'page') {
      const page = await readPage(new Uint8ClampedArray(m.rgba), m.w, m.h, infer, p => post({ t: 'progress', p }))
      post({ t: 'page', page }, page ? [page.ink.data.buffer, page.maps.beam.buffer, page.maps.stem.buffer, page.maps.slur.buffer] as Transferable[] : [])
    } else post({ t: 'score', score: readScore(m.pages) })
  } catch (err) { post({ t: 'error', message: err instanceof Error ? err.message : String(err) }) }
}
