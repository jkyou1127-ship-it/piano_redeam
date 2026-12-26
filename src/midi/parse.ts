import { parseMidi, type MidiEvent } from 'midi-file'
import type { Beat, Note, Song, TempoPoint, Track } from './types'

export type MidiErrorCode =
  | 'EMPTY' | 'NOT_MIDI' | 'BAD_HEADER' | 'FORMAT_2' | 'NO_TRACKS' | 'CORRUPT' | 'NO_NOTES' | 'TOO_LARGE'

export class MidiParseError extends Error {
  constructor(public code: MidiErrorCode, message: string) {
    super(message)
    this.name = 'MidiParseError'
  }
}

const MAX_BYTES = 20 * 1024 * 1024
const fail = (code: MidiErrorCode, msg: string): never => { throw new MidiParseError(code, msg) }

const u16 = (b: Uint8Array, p: number) => (b[p] << 8) | b[p + 1]
const u32 = (b: Uint8Array, p: number) => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0
const tag = (b: Uint8Array, p: number) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3])

function describeForeign(b: Uint8Array): string {
  const head = String.fromCharCode(...b.subarray(0, 16))
  if (head.startsWith('ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'MP3 오디오 파일입니다'
  if (head.startsWith('RIFF')) return 'WAV/RIFF 오디오 파일입니다'
  if (head.startsWith('OggS')) return 'OGG 오디오 파일입니다'
  if (head.startsWith('PK')) return 'ZIP 압축(또는 mxl/mscz 악보) 파일입니다. 압축을 풀고 .mid 파일을 선택하세요'
  if (head.startsWith('%PDF')) return 'PDF 악보 파일입니다'
  if (/^\s*(<!doctype|<html)/i.test(head)) return '웹페이지(HTML)가 저장된 파일입니다. 다운로드가 제대로 되지 않았을 수 있습니다'
  if (/^\s*<\?xml/i.test(head)) return 'MusicXML 등 XML 파일입니다'
  return `MIDI 헤더(MThd)가 없습니다 (첫 바이트: ${[...b.subarray(0, 4)].map(x => x.toString(16).padStart(2, '0')).join(' ')})`
}

/** RIFF(RMID) 컨테이너면 안쪽의 MIDI만 꺼낸다 */
function unwrapRiff(b: Uint8Array): Uint8Array {
  if (b.length < 20 || tag(b, 0) !== 'RIFF' || tag(b, 8) !== 'RMID') return b
  let p = 12
  while (p + 8 <= b.length) {
    const len = b[p + 4] | (b[p + 5] << 8) | (b[p + 6] << 16) | (b[p + 7] << 24)
    if (tag(b, p) === 'data') return b.subarray(p + 8, p + 8 + len)
    p += 8 + len + (len & 1)
    if (len < 0) break
  }
  return b
}

/** midi-file은 텍스트를 latin1로 돌려주므로 UTF-8 → EUC-KR → Shift-JIS 순으로 복원한다 */
function decodeText(raw: string): string {
  const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  if (/^[\x00-\x7f]*$/.test(raw)) return clean(raw)
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0) & 0xff)
  for (const enc of ['utf-8', 'euc-kr', 'shift_jis']) {
    try { return clean(new TextDecoder(enc, { fatal: true }).decode(bytes)) } catch { /* 다음 인코딩 */ }
  }
  return clean(raw)
}

type Ev = MidiEvent & { tick: number }

/** 트랙 하나만 담긴 SMF를 만들어 검증된 파서(midi-file)에 넘긴다 → 한 트랙이 깨져도 나머지는 살린다 */
function parseTrackChunk(data: Uint8Array, division: number): { events: Ev[]; damaged: boolean } {
  const buf = new Uint8Array(22 + data.length)
  buf.set([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, division >> 8, division & 255, 0x4d, 0x54, 0x72, 0x6b,
    data.length >>> 24, (data.length >>> 16) & 255, (data.length >>> 8) & 255, data.length & 255])
  buf.set(data, 22)
  const raw = parseMidi(buf).tracks[0]
  const events: Ev[] = []
  let tick = 0
  let damaged = raw.length === 0 || raw[raw.length - 1].type !== 'endOfTrack'
  for (const e of raw) {
    tick += e.deltaTime
    const n = e as { noteNumber?: number; velocity?: number }
    // 파일이 중간에 잘리면 파서가 undefined 값을 만든다
    if ('noteNumber' in e && !(n.noteNumber! <= 127 && (n.velocity === undefined ? e.type === 'noteAftertouch' : n.velocity <= 127))) {
      damaged = true
      break
    }
    events.push(Object.assign(e, { tick }))
    if (e.type === 'endOfTrack') break
  }
  return { events, damaged }
}

export function buildTempoMap(changes: { tick: number; bpm: number }[], secPerTick: (bpm: number) => number): TempoPoint[] {
  const sorted = changes.filter(c => isFinite(c.bpm) && c.bpm > 0).sort((a, b) => a.tick - b.tick)
  const map: TempoPoint[] = [{ tick: 0, time: 0, bpm: 120 }] // SMF 기본값 120BPM
  for (const c of sorted) {
    const last = map[map.length - 1]
    if (c.tick === last.tick) { last.bpm = c.bpm; continue }
    if (c.bpm === last.bpm) continue
    map.push({ tick: c.tick, bpm: c.bpm, time: last.time + (c.tick - last.tick) * secPerTick(last.bpm) })
  }
  return map
}

export function parseSong(input: ArrayBuffer | Uint8Array, fileName = '제목 없음'): Song {
  const original = input instanceof Uint8Array ? input : new Uint8Array(input)
  if (original.length === 0) fail('EMPTY', '파일이 비어 있습니다 (0바이트). 클라우드 파일이라면 먼저 기기에 다운로드하세요.')
  if (original.length > MAX_BYTES) fail('TOO_LARGE', `파일이 너무 큽니다 (${(original.length / 1048576).toFixed(1)}MB, 최대 20MB).`)

  const b = unwrapRiff(original)
  if (b.length < 4 || tag(b, 0) !== 'MThd') fail('NOT_MIDI', `MIDI 파일이 아닙니다: ${describeForeign(b)}.`)
  if (b.length < 14) fail('BAD_HEADER', 'MIDI 헤더가 잘려 있습니다. 파일을 다시 받아 주세요.')

  const headerLen = u32(b, 4)
  const format = u16(b, 8)
  const declared = u16(b, 10)
  const division = u16(b, 12)
  if (headerLen < 6) fail('BAD_HEADER', `MIDI 헤더 길이가 잘못되었습니다 (${headerLen}).`)
  if (format === 2) fail('FORMAT_2', 'MIDI Format 2(독립 패턴 모음)는 지원하지 않습니다. DAW에서 Format 0 또는 1로 다시 내보내 주세요.')
  if (format > 2) fail('BAD_HEADER', `알 수 없는 MIDI 형식입니다 (Format ${format}).`)
  if (division === 0) fail('BAD_HEADER', '시간 분해능(PPQ)이 0으로 기록된 잘못된 파일입니다.')

  // SMPTE: 상위 바이트가 음수 fps. 템포와 무관하게 틱 길이가 고정된다.
  const smpte = (division & 0x8000) !== 0
  let fps = smpte ? 256 - (division >> 8) : 0
  if (fps === 29) fps = 30000 / 1001
  const tpf = division & 0xff
  if (smpte && (fps === 0 || tpf === 0)) fail('BAD_HEADER', 'SMPTE 시간 형식 값이 잘못되었습니다.')
  const ppq = smpte ? (fps * tpf) / 2 : division // SMPTE에서는 120BPM 가정의 박자 표시용
  const secPerTick = (bpm: number) => smpte ? 1 / (fps * tpf) : 60 / bpm / division

  const warnings: string[] = []
  const chunks: Ev[][] = []
  let lastError = ''
  let seen = 0
  let p = 8 + headerLen
  while (p + 8 <= b.length) {
    const id = tag(b, p)
    const len = u32(b, p + 4)
    const body = b.subarray(p + 8, Math.min(b.length, p + 8 + len))
    p += 8 + len
    if (id !== 'MTrk') continue // 규격상 모르는 청크는 건너뛴다
    seen++
    const cut = body.length < len
    try {
      const { events, damaged } = parseTrackChunk(body, smpte ? 480 : division)
      chunks.push(events)
      if (cut) warnings.push(`트랙 ${seen}: 파일이 중간에 잘려 있어 앞부분만 불러왔습니다.`)
      else if (damaged) warnings.push(`트랙 ${seen}: 끝부분이 손상되어 읽을 수 있는 부분만 불러왔습니다.`)
    } catch (e) {
      lastError = String(e instanceof Error ? e.message : e)
      warnings.push(`트랙 ${seen}: 손상되어 제외했습니다 (${lastError}).`)
    }
  }
  if (seen === 0) fail('NO_TRACKS', '트랙(MTrk) 데이터가 없습니다. 파일이 헤더만 있거나 다운로드 중 잘린 것 같습니다.')
  if (chunks.length === 0) fail('CORRUPT', `모든 트랙이 손상되어 읽을 수 없습니다. (원인: ${lastError})`)
  if (seen < declared && warnings.length === 0) warnings.push(`헤더에는 트랙이 ${declared}개라고 되어 있지만 ${seen}개만 있습니다.`)

  // ── 템포/박자는 모든 트랙에서 모은다
  const tempoEv: { tick: number; bpm: number }[] = []
  const sigEv: { tick: number; num: number; den: number }[] = []
  for (const evs of chunks) for (const e of evs) {
    if (e.type === 'setTempo') tempoEv.push({ tick: e.tick, bpm: 60e6 / e.microsecondsPerBeat })
    else if (e.type === 'timeSignature' && e.numerator > 0 && e.denominator > 0) sigEv.push({ tick: e.tick, num: e.numerator, den: e.denominator })
  }
  const tempos = buildTempoMap(tempoEv, secPerTick)
  let ti = 0
  const toSec = (tick: number) => {
    if (tempos[ti].tick > tick) ti = 0
    while (ti + 1 < tempos.length && tempos[ti + 1].tick <= tick) ti++
    return tempos[ti].time + (tick - tempos[ti].tick) * secPerTick(tempos[ti].bpm)
  }

  // ── 노트: (청크, 채널)별 트랙. 음색 변경으로는 나누지 않는다.
  const tracks: Track[] = []
  const notes: Note[] = []
  const pedals = new Map<number, { time: number; down: boolean }[]>()
  let maxTick = 0
  chunks.forEach((evs, ci) => {
    const endTick = evs.length ? evs[evs.length - 1].tick : 0
    maxTick = Math.max(maxTick, endTick)
    const nameEv = evs.find(e => e.type === 'trackName') as { text: string } | undefined
    const name = nameEv ? decodeText(nameEv.text) : ''
    const byChannel = new Map<number, number>()
    const open = new Map<number, { tick: number; vel: number }[]>()
    const program = new Array<number>(16).fill(0)
    const add = (ch: number, midi: number, on: { tick: number; vel: number }, offTick: number) => {
      let t = byChannel.get(ch)
      if (t === undefined) {
        t = tracks.length
        byChannel.set(ch, t)
        tracks.push({ name, channel: ch, program: program[ch], drum: ch === 9, noteCount: 0, low: 127, high: 0, hand: null })
      }
      const start = toSec(on.tick)
      const end = Math.max(toSec(offTick), start + 0.03)
      notes.push({ midi, start, end, soundEnd: end, vel: on.vel / 127, track: t })
      const tr = tracks[t]
      tr.noteCount++
      tr.low = Math.min(tr.low, midi)
      tr.high = Math.max(tr.high, midi)
    }
    for (const e of evs) {
      if (e.type === 'noteOn') {
        const k = e.channel * 128 + e.noteNumber
        const q = open.get(k)
        if (q) q.push({ tick: e.tick, vel: e.velocity })
        else open.set(k, [{ tick: e.tick, vel: e.velocity }])
      } else if (e.type === 'noteOff') {
        const on = open.get(e.channel * 128 + e.noteNumber)?.shift()
        if (on) add(e.channel, e.noteNumber, on, e.tick)
      } else if (e.type === 'programChange') {
        program[e.channel] = e.programNumber
      } else if (e.type === 'controller' && e.controllerType === 64) {
        const list = pedals.get(e.channel) ?? []
        list.push({ time: toSec(e.tick), down: e.value >= 64 })
        pedals.set(e.channel, list)
      }
    }
    // NoteOff가 없는 노트는 버리지 않고 한 박자(또는 트랙 끝)까지로 닫는다
    for (const [k, q] of open) for (const on of q) add(k >> 7, k & 127, on, Math.min(on.tick + ppq, Math.max(endTick, on.tick + ppq / 4)))
  })
  if (notes.length === 0) fail('NO_NOTES', warnings.length
    ? `연주할 노트를 찾지 못했습니다. ${warnings[0]}`
    : '파일은 정상이지만 노트가 하나도 없습니다 (템포/가사 정보만 있는 MIDI).')

  notes.sort((x, y) => x.start - y.start || x.midi - y.midi)
  applyPedal(notes, tracks, pedals)
  guessHands(tracks, notes)

  const duration = notes.reduce((m, n) => Math.max(m, n.end), 0)
  const lastTick = Math.max(maxTick, 1)
  const beats = buildBeats(sigEv, ppq, lastTick, toSec, duration)

  const song: Song = { title: fileName.replace(/\.(midi?|kar|rmi)$/i, ''), format, duration, notes, tracks, tempos, beats, warnings }
  return song
}

function applyPedal(notes: Note[], tracks: Track[], pedals: Map<number, { time: number; down: boolean }[]>) {
  for (const list of pedals.values()) list.sort((a, b) => a.time - b.time)
  const nextSame = new Map<number, number>()
  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i]
    const list = pedals.get(tracks[n.track].channel)
    if (list?.length) {
      // n.end 직전까지의 마지막 페달 상태
      let lo = 0, hi = list.length
      while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].time <= n.end) lo = m + 1; else hi = m }
      if (lo > 0 && list[lo - 1].down) {
        let j = lo
        while (j < list.length && list[j].down) j++
        n.soundEnd = Math.min(j < list.length ? list[j].time : n.end + 4, n.end + 8)
      }
    }
    const k = tracks[n.track].channel * 128 + n.midi
    const next = nextSame.get(k)
    if (next !== undefined && next > n.start + 0.03) n.soundEnd = Math.min(n.soundEnd, next)
    nextSame.set(k, n.start)
  }
}

function guessHands(tracks: Track[], notes: Note[]) {
  const melodic = tracks.map((_, i) => i).filter(i => !tracks[i].drum)
  for (const i of melodic) {
    const n = tracks[i].name
    if (/right|\brh\b|\br\.h|오른|右|upper|treble/i.test(n)) tracks[i].hand = 'R'
    else if (/left|\blh\b|\bl\.h|왼|左|lower|bass clef/i.test(n)) tracks[i].hand = 'L'
  }
  if (melodic.length === 2 && melodic.every(i => tracks[i].hand === null)) {
    const avg = melodic.map(i => {
      let s = 0
      for (const n of notes) if (n.track === i) s += n.midi
      return s / tracks[i].noteCount
    })
    const hi = avg[0] >= avg[1] ? 0 : 1
    tracks[melodic[hi]].hand = 'R'
    tracks[melodic[1 - hi]].hand = 'L'
  }
}

function buildBeats(sigs: { tick: number; num: number; den: number }[], ppq: number, lastTick: number, toSec: (t: number) => number, duration: number): Beat[] {
  sigs.sort((a, b) => a.tick - b.tick)
  const beats: Beat[] = []
  let sig = { num: 4, den: 4 }
  let si = 0
  let inBar = 0
  let tick = 0
  while (tick <= lastTick && beats.length < 200000) {
    while (si < sigs.length && sigs[si].tick <= tick + 0.5) { sig = sigs[si++]; inBar = 0 }
    const time = toSec(tick)
    if (time > duration + 1) break
    beats.push({ time, down: inBar === 0 })
    inBar = (inBar + 1) % sig.num
    let next = tick + (ppq * 4) / sig.den
    if (si < sigs.length && sigs[si].tick < next) next = sigs[si].tick
    tick = next
  }
  return beats
}

/** 노트가 한 트랙에만 있는 피아노곡을 가온 다(C4) 기준으로 오른손/왼손 트랙으로 나눈다 */
export function canSplitHands(song: Song): boolean {
  const m = song.tracks.filter(t => !t.drum)
  return m.length === 1 && m[0].low < 60 && m[0].high >= 60
}

export function splitHands(song: Song): Song {
  if (!canSplitHands(song)) return song
  const src = song.tracks.findIndex(t => !t.drum)
  const extra = song.tracks.length
  const notes = song.notes.map(n => n.track === src && n.midi < 60 ? { ...n, track: extra } : n)
  const stat = (i: number, hand: 'R' | 'L'): Track => {
    const own = notes.filter(n => n.track === i)
    return { ...song.tracks[src], hand, noteCount: own.length, low: Math.min(...own.map(n => n.midi)), high: Math.max(...own.map(n => n.midi)) }
  }
  const tracks = song.tracks.slice()
  tracks[src] = stat(src, 'R')
  tracks.push(stat(extra, 'L'))
  return { ...song, notes, tracks }
}
