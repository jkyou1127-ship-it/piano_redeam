import type { Note, Role, Song } from '../midi/types'
import { buildTargets, emptyStats, Judge, PracticeGate, WINDOWS, type Grade, type Stats, type Target } from './judge'

export type Mode = 'listen' | 'practice' | 'rhythm'
export type SessionState = 'ready' | 'playing' | 'paused' | 'finished'

/** 오디오 시계 (AudioContext 시간, 초) */
export interface Clock {
  now(): number
  /** performance.now() 기준 시각(ms)을 오디오 시각으로 */
  at(perfMs: number): number
  /** 스피커로 나오기까지의 지연(초) */
  latency(): number
}

export interface SoundSink {
  /** 예약 재생 (자동 연주/반주) */
  schedule(midi: number, vel: number, when: number, dur: number): void
  click(when: number, down: boolean): void
  /** 예약분 포함 모두 정지 */
  stopScheduled(): void
}

export interface SessionOptions {
  mode: Mode
  roles: Role[]
  rate: number
  loop: { a: number; b: number } | null
  /** + = 소리가 화면보다 늦게 들리는 기기(블루투스 등)를 위해 화면/판정을 늦춘다 (초) */
  offset: number
  metronome: boolean
  strayBreaksCombo: boolean
}

export interface Feedback {
  kind: Grade | 'WRONG'
  midi: number
  error: number
  /** performance 기준 ms */
  at: number
}

const LOOKAHEAD = 0.15
const LEAD_IN = 2
const PRACTICE_EARLY = 0.35
export const MIN_LOOP = 0.3

const lowerBound = (n: number, less: (i: number) => boolean) => {
  let lo = 0, hi = n
  while (lo < hi) { const m = (lo + hi) >> 1; if (less(m)) lo = m + 1; else hi = m }
  return lo
}

/** 화면/플랫폼과 무관한 연주 로직. tick()은 타이머와 rAF 양쪽에서 불러도 안전하다. */
export class GameSession {
  state: SessionState = 'ready'
  judge: Judge | null = null
  gate: PracticeGate | null = null
  feedback: Feedback[] = []
  /** 연습 모드에서 입력을 기다리며 멈춘 상태 */
  frozen = false
  loopCount = 0
  lastLoopStats: Stats | null = null
  onChange: () => void = () => {}

  private anchorSong = 0
  private anchorCtx = 0
  private pausedAt = 0
  private auto: Note[] = []
  private autoIdx = 0
  private beatIdx = 0
  private readonly firstNote: number

  constructor(readonly song: Song, readonly opt: SessionOptions, private clock: Clock, private sound: SoundSink) {
    this.firstNote = song.notes[0]?.start ?? 0
    this.rebuild(this.from)
    this.pausedAt = this.leadFor(this.from)
  }

  // ── 구간
  get from() { return this.opt.loop?.a ?? 0 }
  get to() { return this.opt.loop?.b ?? Infinity }
  private get endTime() { return this.opt.loop?.b ?? this.song.duration + 1.2 }

  private leadFor(pos: number) {
    // 곡 처음이면 첫 노트 기준, 아니면 해당 위치 기준으로 준비 시간을 둔다
    const base = pos <= this.firstNote ? this.firstNote : pos
    const lead = this.opt.mode === 'listen' && pos > this.firstNote ? 0.25 : LEAD_IN
    return base - lead * this.opt.rate
  }

  /** 화면이 소리 예약보다 늦게 그려지는 시간(초) */
  visualDelay() { return this.lag }

  private get lag() {
    // 연습 모드는 사용자가 박자를 정하므로 출력 지연 보정이 필요 없다
    return this.opt.mode === 'practice' ? 0 : this.clock.latency() + this.opt.offset
  }

  // ── 시간
  private songAt(ctx: number) { return this.anchorSong + (ctx - this.anchorCtx) * this.opt.rate }

  /** 화면·판정 기준 곡 위치(초) */
  position(ctx = this.clock.now()): number {
    if (this.state !== 'playing') return this.pausedAt
    if (this.frozen) return this.gate!.time
    const p = this.songAt(ctx - this.lag)
    return this.gate ? Math.min(p, this.gate.time) : p
  }

  // ── 조작
  private rebuild(from: number) {
    const { mode, roles } = this.opt
    const start = Math.max(from, this.from)
    const mine = buildTargets(this.song.notes, t => roles[t] === 'play', start, this.to)
    this.judge = mode === 'rhythm' ? new Judge(mine, this.opt.strayBreaksCombo) : null
    this.gate = mode === 'practice' ? new PracticeGate(mine) : null
    this.auto = this.song.notes.filter(n => n.start >= this.from && n.start < this.to &&
      (roles[n.track] === 'auto' || (mode === 'listen' && roles[n.track] === 'play')))
    this.frozen = false
    this.feedback = []
  }

  private startAt(pos: number, ctx = this.clock.now()) {
    this.anchorSong = pos
    this.anchorCtx = ctx
    this.autoIdx = lowerBound(this.auto.length, i => this.auto[i].start < pos - 1e-6)
    this.beatIdx = lowerBound(this.song.beats.length, i => this.song.beats[i].time < pos - 1e-6)
  }

  play() {
    if (this.state === 'playing') return
    if (this.state === 'finished') this.restart()
    // 리듬 모드에서 이어서 할 때는 준비할 시간을 준다 (이미 판정된 노트는 다시 판정하지 않음)
    const resume = this.state === 'paused' && this.opt.mode === 'rhythm' ? this.pausedAt - 1.2 * this.opt.rate : this.pausedAt
    this.startAt(resume)
    this.state = 'playing'
    this.onChange()
    this.tick()
  }

  pause() {
    if (this.state !== 'playing') return
    this.pausedAt = this.position()
    this.state = 'paused'
    this.frozen = false
    this.sound.stopScheduled()
    this.onChange()
  }

  /** 처음(또는 A 지점)부터 다시. 재생 중이었으면 계속 재생 */
  restart() { this.seek(this.from) }

  seek(pos: number) {
    const wasPlaying = this.state === 'playing'
    this.sound.stopScheduled()
    const p = Math.min(Math.max(pos, this.from), Math.min(this.to, this.song.duration))
    this.rebuild(p)
    this.pausedAt = this.leadFor(p)
    this.state = 'ready'
    if (wasPlaying) this.play()
    else this.onChange()
  }

  setRate(rate: number) {
    if (this.state === 'playing') {
      const now = this.clock.now()
      // 화면 위치가 튀지 않도록 지연까지 고려해 다시 기준을 잡는다
      const visual = this.position(now)
      this.opt.rate = rate
      this.sound.stopScheduled()
      if (!this.frozen) this.startAt(visual + this.lag * rate, now)
    } else this.opt.rate = rate
    this.onChange()
  }

  setLoop(loop: { a: number; b: number } | null) {
    if (loop && loop.b - loop.a < MIN_LOOP) return false
    const pos = this.position()
    this.opt.loop = loop
    this.loopCount = 0
    this.lastLoopStats = null
    if (loop) this.seek(loop.a)
    else this.seek(Math.max(0, pos))
    return true
  }

  setRoles(roles: Role[]) {
    const pos = this.position()
    this.opt.roles = roles
    this.seek(Math.max(0, pos))
  }

  // ── 진행
  tick() {
    if (this.state !== 'playing') return
    const now = this.clock.now()
    const { rate } = this.opt

    if (this.gate) {
      if (this.frozen) return
      if (this.songAt(now) >= this.gate.time) {
        // 관문 직전까지의 반주를 내보낸 뒤 멈춘다
        this.scheduleUntil(this.gate.time - 1e-4, now)
        this.frozen = true
        this.onChange()
        return
      }
    }
    const horizon = Math.min(this.songAt(now + LOOKAHEAD), this.gate ? this.gate.time - 1e-4 : Infinity, this.to - 1e-6)
    this.scheduleUntil(horizon, now)

    const pos = this.position(now)
    if (this.judge) {
      for (const m of this.judge.sweep(pos, rate)) this.push({ kind: 'MISS', midi: m.midi, error: 0, at: performance.now() })
    }
    const tail = this.judge && this.opt.loop ? (WINDOWS.GOOD + 0.01) * rate : 0
    if (pos >= this.endTime + tail) {
      if (this.opt.loop) {
        this.loopCount++
        this.lastLoopStats = this.judge?.stats ?? null
        this.sound.stopScheduled()
        this.rebuild(this.from)
        this.startAt(this.leadFor(this.from), now)
      } else {
        this.pausedAt = this.song.duration
        this.state = 'finished'
        this.sound.stopScheduled()
      }
      this.onChange()
    }
  }

  private scheduleUntil(horizon: number, now: number) {
    const { rate } = this.opt
    const toCtx = (t: number) => Math.max(now, this.anchorCtx + (t - this.anchorSong) / rate)
    while (this.autoIdx < this.auto.length && this.auto[this.autoIdx].start <= horizon) {
      const n = this.auto[this.autoIdx++]
      this.sound.schedule(n.midi, n.vel, toCtx(n.start), (n.soundEnd - n.start) / rate)
    }
    const beats = this.song.beats
    while (this.beatIdx < beats.length && beats[this.beatIdx].time <= horizon) {
      const b = beats[this.beatIdx++]
      if (this.opt.metronome) this.sound.click(toCtx(b.time), b.down)
    }
  }

  private push(f: Feedback) {
    this.feedback.push(f)
    if (this.feedback.length > 40) this.feedback.shift()
  }

  /** 터치 보정: 지금 눌러야 할 건반 목록 */
  expected(perfMs: number): number[] {
    if (this.state !== 'playing') return []
    const t = this.position(this.clock.at(perfMs))
    if (this.judge) return this.judge.candidates(t, this.opt.rate)
    if (this.gate && t >= this.gate.time - PRACTICE_EARLY * this.opt.rate) return this.gate.waiting.map(w => w.midi)
    return []
  }

  /** 건반 입력. 맞힌 노트가 있으면 돌려준다(원곡 세기로 소리 내기 위함) */
  press(midi: number, perfMs: number): Target | null {
    if (this.state !== 'playing') return null
    const t = this.position(this.clock.at(perfMs))
    if (this.judge) {
      const r = this.judge.press(midi, t, this.opt.rate)
      if (!r) return null
      this.push({ kind: r.grade, midi, error: r.error, at: performance.now() })
      return r.target
    }
    if (this.gate) {
      const before = this.gate.time
      const r = this.gate.press(midi, t, PRACTICE_EARLY * this.opt.rate)
      if (r === 'ignored') return null
      this.push({ kind: r === 'wrong' ? 'WRONG' : 'PERFECT', midi, error: 0, at: performance.now() })
      if (r === 'wrong') return null
      if (this.frozen && this.gate.time !== before) {
        this.frozen = false
        // 멈춘 지점에서 그대로 출발 (autoIdx는 유지되어 같은 시각의 반주가 지금 울린다)
        this.anchorSong = before
        this.anchorCtx = this.clock.now()
        this.onChange()
        this.tick()
      }
      return r
    }
    return null
  }

  get stats(): Stats { return this.judge?.stats ?? emptyStats() }
}
