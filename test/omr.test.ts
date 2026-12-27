import { readFileSync } from 'node:fs'
import { createCanvas } from '@napi-rs/canvas'
import * as ort from 'onnxruntime-web/wasm'
import { describe, expect, it } from 'vitest'
import { DEMOS } from '../src/midi/demo'
import { parseSong } from '../src/midi/parse'
import type { OmrMeasure, OmrScore } from '../src/omr/assemble'
import { isImage, isPdf } from '../src/omr/import'
import { readPage, readScore } from '../src/omr/recognize'
import { solveMeasure, type Ev } from '../src/omr/rhythm'
import { playOrder, scoreToMidi } from '../src/omr/toMidi'

const ev = (x: number, dur: number, o: Partial<Ev> = {}): Ev => ({
  x, y: 0, tip: 0, dur, staff: 0, dir: 1, group: -1, heads: 1, ref: null, tup: 0, tg: 0, tc: 0, onset: 0, out: 0, ...o,
})
const measure = (p: Partial<OmrMeasure> = {}): OmrMeasure => ({ len: 4, staves: 2, notes: [], doubtful: false, repeatStart: false, repeatEnd: false, ...p })

describe('박자 해석', () => {
  it('두 단의 음을 세로로 맞춘다', () => {
    const r = [ev(0, 1), ev(40, 0.5), ev(65, 0.5), ev(90, 2)], l = [ev(1, 2, { staff: 1 }), ev(90, 2, { staff: 1 })]
    const { len, cost } = solveMeasure([r, l], 4, false)
    expect([len, r.map(e => e.onset), l.map(e => e.onset)]).toEqual([4, [0, 1, 1.5, 2], [0, 2]])
    expect(cost).toBeLessThan(0.3)
  })
  it('숫자가 생략된 셋잇단을 마디 길이로 알아낸다', () => {
    const r = [0, 25, 50].map(x => ev(x, 0.5, { group: 1, tg: 1, tc: 0.5 })), l = [ev(0, 1, { staff: 1 })]
    solveMeasure([r, l], 1, false)
    expect(r.map(e => Number(e.onset.toFixed(3)))).toEqual([0, 0.333, 0.667])
  })
  it('못갖춘마디는 실제 길이를 쓴다', () => {
    expect(solveMeasure([[ev(0, 1)]], 4, true).len).toBe(1)
  })
})

describe('인식 결과 → MIDI', () => {
  it('손을 나누고 도돌이표를 펼친다', () => {
    const score: OmrScore = { staves: 2, measures: [
      measure({ notes: [{ midi: 60, onset: 0, dur: 1, staff: 0 }] }),
      measure({ repeatEnd: true, notes: [{ midi: 40, onset: 1, dur: 1, staff: 1 }] }),
      measure({ len: 3, notes: [{ midi: 64, onset: 0, dur: 3, staff: 0 }] }),
    ] }
    expect(playOrder(score.measures, true)).toHaveLength(5)
    const s = parseSong(scoreToMidi(score, 120, true), 'x.mid')
    expect(s.tracks.map(t => t.hand)).toEqual(['R', 'L'])
    expect(s.notes.map(n => [n.midi, Number(n.start.toFixed(3))])).toEqual([[60, 0], [40, 2.5], [60, 4], [40, 6.5], [64, 8]])
  })
  it('겹친 같은 음은 하나로 합친다', () => {
    const n = { midi: 60, onset: 0, dur: 1, staff: 0 }
    expect(parseSong(scoreToMidi({ staves: 1, measures: [measure({ staves: 1, notes: [n, { ...n, dur: 2 }] })] }, 100, false), 'x.mid').notes).toHaveLength(1)
  })
})

it('파일 종류를 내용으로 구분한다', () => {
  expect(isPdf(new TextEncoder().encode('%PDF-1.7 aaaa'))).toBe(true)
  expect(isPdf(new TextEncoder().encode('MThd........'))).toBe(false)
  expect(isImage(Uint8Array.of(0xff, 0xd8, 0xff, 0))).toBe(true)
})

it('인쇄된 악보 PDF를 원곡과 똑같이 읽는다', async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync('test/fixtures/ode.pdf')), verbosity: 0 }).promise
  const page = await doc.getPage(1)
  const v = page.getViewport({ scale: 2000 / page.getViewport({ scale: 1 }).width })
  const c = createCanvas(Math.round(v.width), Math.round(v.height))
  const g = c.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  await page.render({ canvasContext: g as never, viewport: v }).promise

  ort.env.wasm.numThreads = 1
  const session = await ort.InferenceSession.create(new Uint8Array(readFileSync('public/omr/model.onnx')))
  const data = await readPage(g.getImageData(0, 0, c.width, c.height).data as Uint8ClampedArray, c.width, c.height,
    async (d, h, w) => (await session.run({ x: new ort.Tensor('float32', d, [1, 1, h, w]) })).y.data as Float32Array)
  const got = parseSong(scoreToMidi(readScore([data]), 108, false), 'ode.mid')
  const want = parseSong(DEMOS[0].make(), 'ode.mid')
  // 원곡은 끝부분에서 느려지므로 박 번호로 비교한다
  const list = (s: typeof got) => s.notes.map(n => `${s.beats.filter(b => b.time <= n.start + 0.01).length}:${n.midi}`).sort()
  expect(list(got)).toEqual(list(want))
}, 120000)
