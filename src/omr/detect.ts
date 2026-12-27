import classes from './classes.json'
import type { Gray } from './page'

export type Cls = string
export interface Sym { c: Cls; x: number; y: number; p: number }
/** 2px 격자의 확률 지도 */
export interface Maps { w: number; h: number; beam: Float32Array; stem: Float32Array; slur: Float32Array }
/** 모델 실행기: [1,1,h,w] → [1,C,h/2,w/2] */
export type Infer = (data: Float32Array, h: number, w: number) => Promise<Float32Array>

const NC = classes.length
const HEADS = new Set(['black', 'half', 'whole', 'grace'])
const group = (c: string) => HEADS.has(c) ? 'head' : c.startsWith('rest') ? 'rest' : c.startsWith('flag') ? 'flag' : /^t(\d|C)|^tup/.test(c) ? 'digit' : c.endsWith('clef') ? 'clef' : c === 'dot' ? 'dot' : 'acc'
const RADIUS: Record<string, number> = { head: 5, rest: 9, flag: 7, digit: 7, clef: 14, dot: 3, acc: 5 }
const sig = (v: number) => 1 / (1 + Math.exp(-v))

export async function detect(g: Gray, infer: Infer, onProgress: (p: number) => void): Promise<{ syms: Sym[]; maps: Maps }> {
  const TILE = 512, PAD = 96
  const W = Math.ceil(g.w / 16) * 16, mw = W / 2, mh = Math.ceil(g.h / 2)
  const maps: Maps = { w: mw, h: mh, beam: new Float32Array(mw * mh), stem: new Float32Array(mw * mh), slur: new Float32Array(mw * mh) }
  const raw: Sym[] = []
  for (let y0 = 0; y0 < g.h; y0 += TILE - 2 * PAD) {
    const input = new Float32Array(W * TILE)
    const off = y0 - PAD
    let ink = 0
    for (let y = 0; y < TILE; y++) {
      const sy = y + off
      if (sy >= 0 && sy < g.h) for (let x = 0; x < g.w; x++) { const v = g.data[sy * g.w + x]; input[y * W + x] = v; ink += v }
    }
    if (ink < 200) continue // 빈 여백
    const out = await infer(input, TILE, W)
    const th = TILE / 2, plane = mw * th
    for (let y = PAD / 2; y < th - PAD / 2; y++) {
      const gy = y + off / 2
      if (gy < 0 || gy >= mh) continue
      for (let x = 0; x < mw; x++) {
        const i = y * mw + x, o = gy * mw + x
        maps.beam[o] = sig(out[NC * plane + i]); maps.stem[o] = sig(out[(NC + 1) * plane + i]); maps.slur[o] = sig(out[(NC + 2) * plane + i])
        for (let c = 0; c < NC; c++) {
          const v = out[c * plane + i]
          if (v < -0.85 || x < 1 || x >= mw - 1) continue // 확률 0.3
          let peak = true
          for (let dy = -1; dy <= 1 && peak; dy++) for (let dx = -1; dx <= 1; dx++) {
            const q = out[c * plane + (y + dy) * mw + x + dx]
            if (q > v || (q === v && (dy < 0 || (dy === 0 && dx < 0)))) { peak = false; break }
          }
          if (!peak) continue
          // 봉우리 주변 무게중심으로 반 칸 단위까지 위치를 구한다
          let sw = 0, sx = 0, syy = 0
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const q = sig(out[c * plane + (y + dy) * mw + x + dx]); sw += q; sx += q * dx; syy += q * dy }
          raw.push({ c: classes[c], x: (x + sx / sw) * 2 + 0.5, y: (gy + syy / sw) * 2 + 0.5, p: sig(v) })
        }
      }
    }
    onProgress(Math.min(1, (y0 + TILE - 2 * PAD) / g.h))
  }
  raw.sort((a, b) => b.p - a.p)
  const syms: Sym[] = []
  for (const s of raw) {
    const k = group(s.c), r = RADIUS[k]
    if (!syms.some(t => group(t.c) === k && Math.abs(t.x - s.x) < r && Math.abs(t.y - s.y) < (k === 'head' ? 3.6 : r))) syms.push(s)
  }
  return { syms, maps }
}
