import { assemble, type OmrScore, type PageData } from './assemble'
import { detect, type Infer } from './detect'
import { D, findStaves, resample, skewAngle, staffSpacing, toInk } from './page'

const pack = (a: Float32Array) => Uint8Array.from(a, v => Math.max(0, Math.min(255, Math.round(v * 255))))

/** 그림 한 쪽 → 기호. 오선이 없는 쪽(표지 등)은 null */
export async function readPage(rgba: Uint8ClampedArray, w: number, h: number, infer: Infer, onProgress: (p: number) => void = () => {}): Promise<PageData | null> {
  const raw = toInk(rgba, w, h)
  const space = staffSpacing(raw)
  if (!space) return null
  let ink = resample(raw, D / space, skewAngle(raw))
  let staves = findStaves(ink)
  if (!staves.length) return null
  // 첫 추정 간격의 오차를 실제 오선으로 다시 재서 보정한다
  const fine = staffSpacing(ink)
  if (fine && Math.abs(fine / D - 1) > 0.012) {
    const again = resample(raw, (D / space) * (D / fine), skewAngle(raw))
    const s2 = findStaves(again)
    if (s2.length >= staves.length) { ink = again; staves = s2 }
  }
  const { syms, maps } = await detect(ink, infer, onProgress)
  return {
    ink: { w: ink.w, h: ink.h, data: pack(ink.data) }, staves, syms,
    maps: { w: maps.w, h: maps.h, beam: pack(maps.beam), stem: pack(maps.stem), slur: pack(maps.slur) },
  }
}

export function readScore(pages: (PageData | null)[]): OmrScore {
  return assemble(pages.filter((p): p is PageData => p !== null))
}
