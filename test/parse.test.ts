import tone from '@tonejs/midi'
import { writeMidi, type MidiEvent } from 'midi-file'
import { describe, expect, it } from 'vitest'
import { DEMOS } from '../src/midi/demo'
import { canSplitHands, MidiParseError, parseSong, splitHands } from '../src/midi/parse'

const on = (dt: number, n: number, ch = 0, v = 80): MidiEvent => ({ deltaTime: dt, type: 'noteOn', channel: ch, noteNumber: n, velocity: v })
const off = (dt: number, n: number, ch = 0): MidiEvent => ({ deltaTime: dt, type: 'noteOff', channel: ch, noteNumber: n, velocity: 0 })
const tempo = (dt: number, bpm: number): MidiEvent => ({ deltaTime: dt, meta: true, type: 'setTempo', microsecondsPerBeat: 60e6 / bpm })
const eot: MidiEvent = { deltaTime: 0, meta: true, type: 'endOfTrack' }
const make = (format: 0 | 1 | 2, tracks: MidiEvent[][], opt = {}) =>
  Uint8Array.from(writeMidi({ header: { format, numTracks: tracks.length, ticksPerBeat: 480 }, tracks }, opt))
const code = (f: () => unknown) => {
  try { f() } catch (e) { return e instanceof MidiParseError ? e.code : `unexpected: ${e}` }
  return 'no error'
}

describe('정상 파일', () => {
  it('Format 1 멀티 트랙 + 템포 변화', () => {
    const s = parseSong(make(1, [
      [tempo(0, 120), tempo(960, 60), eot],
      [on(0, 72), off(480, 72), on(480, 74), off(480, 74), on(0, 76), off(480, 76), eot],
      [on(0, 48, 1), off(1920, 48, 1), eot],
    ]))
    const r = s.notes.filter(n => n.track === 0)
    expect(r.map(n => n.start)).toEqual([0, 1, 2]) // 960틱(1초) 이후 60BPM → 한 박 1초
    expect(r[1].end).toBeCloseTo(2)
    expect(s.tracks.map(t => t.hand)).toEqual(['R', 'L'])
    expect(s.duration).toBeCloseTo(3)
  })

  it('Format 0은 채널별로 나누고 드럼을 표시한다', () => {
    const s = parseSong(make(0, [[on(0, 60, 0), on(0, 40, 1), on(0, 36, 9), off(480, 60, 0), off(0, 40, 1), off(0, 36, 9), eot]]))
    expect(s.tracks.map(t => [t.channel, t.drum])).toEqual([[0, false], [1, false], [9, true]])
  })

  it('러닝 스테이터스와 velocity 0 NoteOff', () => {
    const s = parseSong(make(0, [[on(0, 60), off(240, 60), on(0, 62), off(240, 62), eot]], { running: true, useByte9ForNoteOff: true }))
    expect(s.notes.map(n => [n.midi, n.start, n.end])).toEqual([[60, 0, 0.25], [62, 0.25, 0.5]])
  })

  it('노트 도중 음색이 바뀌어도, NoteOff가 없어도 노트를 잃지 않는다', () => {
    const s = parseSong(make(0, [[on(0, 60), { deltaTime: 100, type: 'programChange', channel: 0, programNumber: 5 }, off(380, 60), on(0, 64), eot]]))
    expect(s.notes).toHaveLength(2)
    expect(s.tracks).toHaveLength(1)
    expect(s.notes[0].end).toBeCloseTo(0.5)
  })

  it('첫 템포 이벤트가 0틱이 아니면 그 전은 120BPM', () => {
    const s = parseSong(make(0, [[tempo(480, 60), on(480, 60), off(480, 60), eot]]))
    expect(s.notes[0].start).toBeCloseTo(1.5)
  })

  it('SMPTE 시간 형식 (25fps × 40틱 = 1ms)', () => {
    const b = make(0, [[on(1000, 60), off(500, 60), eot]])
    b[12] = 256 - 25; b[13] = 40
    const s = parseSong(b)
    expect(s.notes[0].start).toBeCloseTo(1)
    expect(s.notes[0].end).toBeCloseTo(1.5)
  })

  it('서스테인 페달은 소리 길이만 늘린다', () => {
    const cc = (dt: number, value: number): MidiEvent => ({ deltaTime: dt, type: 'controller', channel: 0, controllerType: 64, value })
    const s = parseSong(make(0, [[cc(0, 127), on(0, 60), off(480, 60), cc(960, 0), eot]]))
    expect(s.notes[0].end).toBeCloseTo(0.5)
    expect(s.notes[0].soundEnd).toBeCloseTo(1.5)
  })

  it('RIFF(RMID) 포장과 모르는 청크를 처리한다', () => {
    const m = make(0, [[on(0, 60), off(480, 60), eot]])
    const alien = [0x58, 0x46, 0x49, 0x48, 0, 0, 0, 2, 1, 2]
    const mid = [...m.slice(0, 14), ...alien, ...m.slice(14)]
    const le = (n: number) => [n & 255, (n >> 8) & 255, 0, 0]
    const str = (s: string) => [...s].map(c => c.charCodeAt(0))
    const s = parseSong(Uint8Array.from([...str('RIFF'), ...le(mid.length + 12), ...str('RMIDdata'), ...le(mid.length), ...mid]))
    expect(s.notes).toHaveLength(1)
  })

  it('한글 트랙 이름(UTF-8/EUC-KR) 복원', () => {
    const name = (bytes: number[]): MidiEvent => ({ deltaTime: 0, meta: true, type: 'trackName', text: String.fromCharCode(...bytes) })
    const n = [on(0, 60), off(9, 60), eot]
    const s = parseSong(make(1, [[name([...new TextEncoder().encode('오른손')]), ...n], [name([0xbf, 0xde, 0xbc, 0xd5]), ...n]]))
    expect(s.tracks.map(t => [t.name, t.hand])).toEqual([['오른손', 'R'], ['왼손', 'L']])
  })

  it('내장 데모: @tonejs/midi와 노트 시각이 일치하고 양손 길이가 맞는다', () => {
    for (const d of DEMOS) {
      const bytes = d.make()
      const s = parseSong(bytes, d.fileName)
      const ref = new tone.Midi(bytes).tracks.flatMap(t => t.notes.map(n => [n.midi, n.time, n.duration])).sort((a, b) => a[1] - b[1] || a[0] - b[0])
      expect(s.notes).toHaveLength(ref.length)
      s.notes.forEach((n, i) => {
        expect(n.midi).toBe(ref[i][0])
        expect(n.start).toBeCloseTo(ref[i][1], 4)
      })
      expect(s.warnings).toEqual([])
      const ends = [0, 1].map(t => Math.max(...s.notes.filter(n => n.track === t).map(n => n.end)))
      expect(Math.abs(ends[0] - ends[1])).toBeLessThan(1.2)
    }
  })

  it('한 트랙 피아노곡 손 분리', () => {
    const s = parseSong(make(0, [[on(0, 48), on(0, 72), off(480, 48), off(0, 72), eot]]))
    expect(canSplitHands(s)).toBe(true)
    expect(splitHands(s).tracks.map(t => [t.hand, t.noteCount])).toEqual([['R', 1], ['L', 1]])
  })
})

describe('오류 원인 구분', () => {
  const ok = make(1, [[on(0, 60), off(480, 60), eot], [on(0, 40), off(480, 40), eot]])
  it('각 원인별 코드', () => {
    expect(code(() => parseSong(new Uint8Array()))).toBe('EMPTY')
    expect(code(() => parseSong(new TextEncoder().encode('ID3xxxxxxxxxxxxxxxx')))).toBe('NOT_MIDI')
    expect(code(() => parseSong(ok.slice(0, 10)))).toBe('BAD_HEADER')
    expect(code(() => parseSong(ok.slice(0, 14)))).toBe('NO_TRACKS')
    expect(code(() => parseSong(make(2, [[on(0, 60), off(1, 60), eot]])))).toBe('FORMAT_2')
    expect(code(() => parseSong(make(1, [[tempo(0, 100), eot]])))).toBe('NO_NOTES')
    const bad = make(0, [[on(0, 60), eot]]); bad[23] = 0xf4
    expect(code(() => parseSong(bad))).toBe('CORRUPT')
  })
  it('MP3를 고르면 그렇게 알려준다', () => {
    expect(() => parseSong(new TextEncoder().encode('ID3xxxxxxxxxxxxxxxx'))).toThrow(/MP3/)
  })
  it('중간에 잘린 파일은 경고와 함께 앞부분을 살린다', () => {
    const s = parseSong(ok.slice(0, -9))
    expect(s.notes.length).toBeGreaterThanOrEqual(1)
    expect(s.warnings.length).toBeGreaterThan(0)
  })
  it('무작위로 망가뜨려도 MidiParseError 외의 예외/NaN/무한루프가 없다', () => {
    let seed = 1
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    const base = DEMOS[0].make()
    for (let k = 0; k < 1500; k++) {
      const b = base.slice(0, rnd() < 0.3 ? Math.floor(rnd() * base.length) : base.length)
      for (let j = 0; j < 6; j++) b[Math.floor(rnd() * b.length)] = Math.floor(rnd() * 256)
      try {
        const s = parseSong(b)
        for (const n of s.notes) if (!(n.start >= 0 && n.end > n.start && n.midi <= 127 && n.vel <= 1)) throw new Error(`bad note ${JSON.stringify(n)}`)
      } catch (e) { if (!(e instanceof MidiParseError)) throw e }
    }
  })
})
