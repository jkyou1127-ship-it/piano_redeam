import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import type { OmrScore, PageData } from './assemble'
import type { FromWorker, ToWorker } from './worker'

export interface ScoreResult { score: OmrScore; pages: number; skipped: number[] }
export type Progress = (fraction: number, text: string) => void
export class Cancelled extends Error {}

const MAX_PAGES = 60
const AREA = 2000 * 2829 // A4 한 쪽을 가로 2000px로 그릴 때의 넓이

export const isPdf = (b: Uint8Array) => {
  for (let i = 0; i < Math.min(1024, b.length - 4); i++) if (b[i] === 0x25 && b[i + 1] === 0x50 && b[i + 2] === 0x44 && b[i + 3] === 0x46) return true
  return false
}
export const isImage = (b: Uint8Array) =>
  (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) || (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) ||
  (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45)

interface Source { count: number; render: (i: number) => Promise<ImageData>; close: () => void }

function canvasFor(w: number, h: number) {
  const k = Math.sqrt(AREA / (w * h))
  const c = document.createElement('canvas')
  c.width = Math.round(w * k); c.height = Math.round(h * k)
  const g = c.getContext('2d', { willReadFrequently: true })
  if (!g) throw new Error('메모리가 부족해 악보를 그리지 못했습니다. 다른 앱을 닫고 다시 시도해 주세요.')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  return { c, g, k, take() { const d = g.getImageData(0, 0, c.width, c.height); c.width = c.height = 0; return d } }
}

async function openPdf(bytes: Uint8Array): Promise<Source> {
  const [pdfjs, { default: PdfWorker }] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker')])
  const port = new PdfWorker()
  const worker = new pdfjs.PDFWorker({ port } as unknown as ConstructorParameters<typeof pdfjs.PDFWorker>[0])
  const close = () => { worker.destroy(); port.terminate() }
  try {
    const doc = await pdfjs.getDocument({ data: bytes.slice(), worker, verbosity: 0, isEvalSupported: false }).promise
    return {
      count: doc.numPages, close,
      async render(i) {
        const page = await doc.getPage(i + 1)
        const v = page.getViewport({ scale: 1 })
        const k = canvasFor(v.width, v.height)
        await page.render({ canvasContext: k.g, viewport: page.getViewport({ scale: k.k }) }).promise
        page.cleanup()
        return k.take()
      },
    }
  } catch (e) {
    close()
    const name = (e as Error)?.name
    if (name === 'PasswordException') throw new Error('암호가 걸린 PDF입니다. 암호를 푼 파일로 다시 시도해 주세요.')
    if (name === 'InvalidPDFException') throw new Error('PDF 파일이 손상되어 열 수 없습니다.')
    throw e
  }
}

async function openImage(bytes: Uint8Array): Promise<Source> {
  let bmp: ImageBitmap
  try { bmp = await createImageBitmap(new Blob([bytes as BlobPart])) } catch { throw new Error('그림 파일을 열 수 없습니다.') }
  return {
    count: 1, close: () => bmp.close(),
    async render() { const k = canvasFor(bmp.width, bmp.height); k.g.drawImage(bmp, 0, 0, k.c.width, k.c.height); return k.take() },
  }
}

/** 요청 하나를 보내고 답을 기다리는 워커 */
function reader() {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  return {
    end: () => w.terminate(),
    ask<T extends FromWorker['t']>(m: ToWorker, want: T, transfer: Transferable[] = [], onProgress?: (p: number) => void) {
      return new Promise<Extract<FromWorker, { t: T }>>((ok, no) => {
        w.onerror = e => no(new Error(e.message || '악보 인식기를 실행하지 못했습니다.'))
        w.onmessage = (e: MessageEvent<FromWorker>) => {
          if (e.data.t === 'progress') onProgress?.(e.data.p)
          else if (e.data.t === 'error') no(new Error(e.data.message))
          else if (e.data.t === want) ok(e.data as Extract<FromWorker, { t: T }>)
        }
        w.postMessage(m, transfer)
      })
    },
  }
}

const load = async (url: string) => {
  const r = await fetch(url)
  if (!r.ok) throw new Error('악보 인식 모델을 불러오지 못했습니다.')
  return r.arrayBuffer()
}

/** 악보 PDF·그림 → 음표. 모든 처리는 기기 안에서만 이뤄진다. */
export async function readSheet(bytes: Uint8Array, onProgress: Progress, signal: AbortSignal): Promise<ScoreResult> {
  onProgress(0, '악보를 여는 중…')
  const src = isPdf(bytes) ? await openPdf(bytes) : await openImage(bytes)
  const pool: ReturnType<typeof reader>[] = []
  let abort = () => {}
  const stopped = new Promise<never>((_, no) => { abort = () => no(new Cancelled()) })
  stopped.catch(() => {})
  signal.addEventListener('abort', abort)
  try {
    if (signal.aborted) throw new Cancelled()
    if (src.count > MAX_PAGES) throw new Error(`한 번에 ${MAX_PAGES}쪽까지 읽을 수 있습니다. 이 파일은 ${src.count}쪽입니다.`)
    const work = async () => {
      const [model, wasm] = await Promise.all([load('omr/model.onnx'), load(wasmUrl)])
      const cores = navigator.hardwareConcurrency || 4
      const mem = (navigator as { deviceMemory?: number }).deviceMemory ?? 4
      const n = Math.max(1, Math.min(src.count, mem >= 6 ? 3 : mem >= 3 ? 2 : 1, Math.floor(cores / 2)))
      for (let i = 0; i < n; i++) pool.push(reader())
      await Promise.all(pool.map(r => r.ask({ t: 'init', model, wasm }, 'ready')))
      const pages: (PageData | null)[] = Array(src.count).fill(null)
      const part = new Float64Array(src.count)
      const report = () => {
        const sum = part.reduce((a, b) => a + b, 0)
        onProgress(sum / src.count * 0.95, `음표를 읽는 중… ${Math.min(src.count, Math.floor(sum) + 1)}/${src.count}쪽`)
      }
      report()
      let next = 0
      let drawing: Promise<unknown> = Promise.resolve()
      await Promise.all(pool.map(async r => {
        while (next < src.count) {
          const i = next++
          const im = await (drawing = drawing.then(() => src.render(i))) as ImageData // 캔버스는 한 번에 한 장만
          const a = await r.ask({ t: 'page', rgba: im.data.buffer as ArrayBuffer, w: im.width, h: im.height }, 'page', [im.data.buffer as ArrayBuffer], p => { part[i] = p * 0.98; report() })
          pages[i] = a.page
          part[i] = 1
          report()
        }
      }))
      onProgress(0.96, '박자를 맞추는 중…')
      const good = pages.filter((p): p is PageData => p !== null)
      if (!good.length) throw new Error('오선을 찾지 못했습니다. 악보가 맞는지 확인해 주세요. 사진이라면 정면에서 밝게 찍은 것이 필요합니다.')
      const { score } = await pool[0].ask({ t: 'score', pages: good }, 'score')
      if (!score.measures.some(m => m.notes.length)) throw new Error('음표를 찾지 못했습니다. 타브 악보나 가사 악보는 읽을 수 없습니다.')
      return { score, pages: src.count, skipped: pages.flatMap((p, i) => p ? [] : [i + 1]) }
    }
    return await Promise.race([work(), stopped])
  } finally {
    signal.removeEventListener('abort', abort)
    pool.forEach(r => r.end())
    src.close()
  }
}
