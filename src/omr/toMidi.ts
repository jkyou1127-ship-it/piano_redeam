import { writeMidi, type MidiEvent } from 'midi-file'
import type { OmrMeasure, OmrScore } from './assemble'

const PPQ = 480

/** 도돌이표를 펼친 마디 순서 (1·2번 괄호는 구분하지 못한다) */
export function playOrder(ms: OmrMeasure[], repeats: boolean): OmrMeasure[] {
  if (!repeats) return ms
  const out: OmrMeasure[] = []
  let from = 0
  ms.forEach((m, i) => {
    if (m.repeatStart) from = i
    out.push(m)
    if (m.repeatEnd) { out.push(...ms.slice(from, i + 1)); from = i + 1 }
  })
  return out
}

function meter(len: number): [number, number] {
  for (const den of [4, 8, 16, 32]) {
    const n = len * den / 4
    if (Math.abs(n - Math.round(n)) < 0.01) return [Math.max(1, Math.round(n)), den]
  }
  return [Math.max(1, Math.round(len * 8)), 32]
}

/** 인식 결과 → 표준 MIDI 파일. 이후는 일반 MIDI를 불러온 것과 똑같이 처리된다. */
export function scoreToMidi(score: OmrScore, bpm: number, repeats: boolean): Uint8Array {
  const order = playOrder(score.measures, repeats)
  const conductor: MidiEvent[] = [{ deltaTime: 0, meta: true, type: 'setTempo', microsecondsPerBeat: Math.round(60e6 / bpm) }]
  const perStaff: { on: number; off: number; midi: number }[][] = Array.from({ length: score.staves }, () => [])
  let beat = 0, lastTick = 0, sig = ''
  for (const m of order) {
    const [num, den] = meter(m.len)
    const tick = Math.round(beat * PPQ)
    if (`${num}/${den}` !== sig) {
      sig = `${num}/${den}`
      conductor.push({ deltaTime: tick - lastTick, meta: true, type: 'timeSignature', numerator: num, denominator: den, metronome: 24, thirtyseconds: 8 })
      lastTick = tick
    }
    for (const n of m.notes) {
      // 단 수가 다른 줄은 아래(피아노)부터 맞춘다
      const on = Math.round((beat + n.onset) * PPQ)
      perStaff[n.staff + score.staves - m.staves]?.push({ on, off: on + Math.max(30, Math.round(n.dur * PPQ * 0.96)), midi: n.midi })
    }
    beat += m.len
  }
  conductor.push({ deltaTime: 0, meta: true, type: 'endOfTrack' })

  const tracks = perStaff.map((list, i) => {
    const fromEnd = score.staves - 1 - i
    const name = score.staves === 1 ? 'Right Hand' : fromEnd === 0 ? 'Left Hand' : fromEnd === 1 ? 'Right Hand' : `Part ${i + 1}`
    // 두 성부가 같은 건반을 겹쳐 쓰면 하나로 합친다 (한 건반은 한 번만 누를 수 있다)
    list.sort((a, b) => a.midi - b.midi || a.on - b.on || b.off - a.off)
    const kept: typeof list = []
    for (const n of list) {
      const p = kept[kept.length - 1]
      if (p && p.midi === n.midi && n.on - p.on < 20) { p.off = Math.max(p.off, n.off); continue }
      if (p && p.midi === n.midi && p.off > n.on - 10) p.off = Math.max(p.on + 10, n.on - 10)
      kept.push({ ...n })
    }
    const evs = kept.filter(n => n.midi >= 21 && n.midi <= 108).flatMap(n => [
      { t: n.on, o: 1, ev: { deltaTime: 0, type: 'noteOn', channel: i % 9, noteNumber: n.midi, velocity: fromEnd === 0 && score.staves > 1 ? 68 : 88 } },
      { t: n.off, o: 0, ev: { deltaTime: 0, type: 'noteOff', channel: i % 9, noteNumber: n.midi, velocity: 0 } },
    ]).sort((a, b) => a.t - b.t || a.o - b.o)
    let last = 0
    const out: MidiEvent[] = [{ deltaTime: 0, meta: true, type: 'trackName', text: name }]
    for (const e of evs) { out.push({ ...e.ev, deltaTime: e.t - last } as MidiEvent); last = e.t }
    out.push({ deltaTime: 0, meta: true, type: 'endOfTrack' })
    return out
  })
  return Uint8Array.from(writeMidi({ header: { format: 1, numTracks: tracks.length + 1, ticksPerBeat: PPQ }, tracks: [conductor, ...tracks] }))
}
