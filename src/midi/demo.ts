import { writeMidi, type MidiEvent } from 'midi-file'

// 저작권이 만료된 곡을 직접 입력한 내장 데모. 불러온 파일과 똑같이 SMF 바이트 → 파서 경로를 탄다.
const PPQ = 480
const PITCH: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** "E4:1 C4+E4+G4:2 r:1" — 음:박자, +는 화음, r은 쉼표 */
function voice(name: string, channel: number, score: string, vel: number): MidiEvent[] {
  const abs: { tick: number; order: number; ev: MidiEvent }[] = []
  let tick = 0
  for (const tok of score.trim().split(/\s+/)) {
    const [names, len] = tok.split(':')
    const dur = Math.round(parseFloat(len) * PPQ)
    if (names !== 'r') for (const n of names.split('+')) {
      const m = /^([A-G])(#|b)?(\d)$/.exec(n)!
      const noteNumber = PITCH[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 1) * 12
      abs.push({ tick, order: 1, ev: { deltaTime: 0, type: 'noteOn', channel, noteNumber, velocity: vel } })
      abs.push({ tick: tick + Math.round(dur * 0.94), order: 0, ev: { deltaTime: 0, type: 'noteOff', channel, noteNumber, velocity: 0 } })
    }
    tick += dur
  }
  abs.sort((a, b) => a.tick - b.tick || a.order - b.order)
  let last = 0
  const evs: MidiEvent[] = [{ deltaTime: 0, meta: true, type: 'trackName', text: name }]
  for (const a of abs) { evs.push({ ...a.ev, deltaTime: a.tick - last } as MidiEvent); last = a.tick }
  evs.push({ deltaTime: 0, meta: true, type: 'endOfTrack' })
  return evs
}

function build(tempos: [beat: number, bpm: number][], num: number, den: number, right: string, left: string): Uint8Array {
  const conductor: MidiEvent[] = [{ deltaTime: 0, meta: true, type: 'timeSignature', numerator: num, denominator: den, metronome: 24, thirtyseconds: 8 }]
  let last = 0
  for (const [beat, bpm] of tempos) {
    conductor.push({ deltaTime: Math.round((beat - last) * PPQ), meta: true, type: 'setTempo', microsecondsPerBeat: Math.round(60e6 / bpm) })
    last = beat
  }
  conductor.push({ deltaTime: 0, meta: true, type: 'endOfTrack' })
  return Uint8Array.from(writeMidi({
    header: { format: 1, numTracks: 3, ticksPerBeat: PPQ },
    tracks: [conductor, voice('Right Hand', 0, right, 92), voice('Left Hand', 1, left, 68)],
  }))
}

const odeA = 'E4:1 E4:1 F4:1 G4:1 G4:1 F4:1 E4:1 D4:1 C4:1 C4:1 D4:1 E4:1'
const odeR = `${odeA} E4:1.5 D4:.5 D4:2 ${odeA} D4:1.5 C4:.5 C4:2
  D4:1 D4:1 E4:1 C4:1 D4:1 E4:.5 F4:.5 E4:1 C4:1 D4:1 E4:.5 F4:.5 E4:1 D4:1 C4:1 D4:1 G3:2
  ${odeA} D4:1.5 C4:.5 C4+E4+G4:2`
const odeLA = 'C3+G3:4 G2+D3:4 C3+G3:4'
const odeL = `${odeLA} G2+D3:4 ${odeLA} G2:2 C3:2 G2:4 G2:4 G2:4 D3:2 G2:2 ${odeLA} G2:2 C2+C3:2`

const elA = 'E5:.25 D#5:.25 E5:.25 D#5:.25 E5:.25 B4:.25 D5:.25 C5:.25 A4:.5 r:.25 C4:.25 E4:.25 A4:.25 B4:.5 r:.25 E4:.25'
const elR = `r:1 ${elA} G#4:.25 B4:.25 C5:.5 r:.25 E4:.25 ${elA} C5:.25 B4:.25 A4:.5 r:.5 ${elA} G#4:.25 B4:.25 C5:.5 r:.25 E4:.25 ${elA} C5:.25 B4:.25 A4:1`
const elL1 = 'r:2 A2:.25 E3:.25 A3:.25 r:.75 E2:.25 E3:.25 G#3:.25 r:.75 A2:.25 E3:.25 A3:.25 r:.25'
const elL2 = 'r:2 A2:.25 E3:.25 A3:.25 r:.75 E2:.25 E3:.25 G#3:.25 r:.75 A2:.25 E3:.25 A3:.25 r:.25'
const elL = `r:1 ${elL1} ${elL2} ${elL1} ${elL2}`

export const DEMOS = [
  { fileName: '환희의 송가 (데모).mid', make: () => build([[0, 108], [60, 96], [62, 80]], 4, 4, odeR, odeL) },
  { fileName: '엘리제를 위하여 도입부 (데모).mid', make: () => build([[0, 66], [20, 72], [40, 66]], 3, 8, elR, elL) },
]
