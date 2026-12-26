import type { Note } from '../midi/types'

export type Grade = 'PERFECT' | 'GREAT' | 'GOOD' | 'MISS'

/** 판정 범위(±초, 실제 시간 기준 — 재생 속도를 낮춰도 체감 난이도가 같다) */
export const WINDOWS = { PERFECT: 0.045, GREAT: 0.09, GOOD: 0.14 } as const
const WEIGHT: Record<Grade, number> = { PERFECT: 1, GREAT: 0.8, GOOD: 0.5, MISS: 0 }

export interface Target {
  midi: number
  start: number
  end: number
  vel: number
  track: number
  grade: Grade | null
}

export interface Stats {
  total: number
  judged: number
  PERFECT: number
  GREAT: number
  GOOD: number
  MISS: number
  combo: number
  maxCombo: number
  /** 정답이 아닌 건반을 누른 횟수 */
  stray: number
  /** 빠름/느림 평균 확인용 (초 합계, + = 늦음) */
  errorSum: number
  accuracy: number
  score: number
}

export const emptyStats = (total = 0): Stats => ({
  total, judged: 0, PERFECT: 0, GREAT: 0, GOOD: 0, MISS: 0, combo: 0, maxCombo: 0, stray: 0, errorSum: 0, accuracy: 100, score: 0,
})

/** 두 트랙이 같은 건반을 동시에 치는 경우 한 번 누르면 되도록 합친다 */
export function buildTargets(notes: Note[], isMine: (track: number) => boolean, from: number, to: number): Target[] {
  const out: Target[] = []
  const lastByMidi = new Map<number, Target>()
  for (const n of notes) {
    if (n.start < from || n.start >= to || !isMine(n.track)) continue
    const prev = lastByMidi.get(n.midi)
    if (prev && n.start - prev.start < 0.03) { prev.end = Math.max(prev.end, n.end); continue }
    const t: Target = { midi: n.midi, start: n.start, end: n.end, vel: n.vel, track: n.track, grade: null }
    lastByMidi.set(n.midi, t)
    out.push(t)
  }
  return out
}

export function gradeFor(absSeconds: number): Grade {
  if (absSeconds <= WINDOWS.PERFECT) return 'PERFECT'
  if (absSeconds <= WINDOWS.GREAT) return 'GREAT'
  if (absSeconds <= WINDOWS.GOOD) return 'GOOD'
  return 'MISS'
}

export class Judge {
  stats: Stats
  private missIdx = 0

  constructor(public targets: Target[], private strayBreaksCombo = false) {
    this.stats = emptyStats(targets.length)
  }

  /** 판정 범위 안에서 시간상 가장 가까운 미판정 노트 */
  find(midi: number, t: number, rate: number): Target | null {
    const w = WINDOWS.GOOD * rate
    let best: Target | null = null
    for (let i = this.missIdx; i < this.targets.length; i++) {
      const g = this.targets[i]
      if (g.start > t + w) break
      if (g.grade === null && g.midi === midi && t - g.start <= w && (!best || Math.abs(g.start - t) < Math.abs(best.start - t))) best = g
    }
    return best
  }

  /** 지금 누르면 인정되는 건반들 (터치 보정용) */
  candidates(t: number, rate: number): number[] {
    const w = WINDOWS.GOOD * rate
    const out: number[] = []
    for (let i = this.missIdx; i < this.targets.length && this.targets[i].start <= t + w; i++) {
      const g = this.targets[i]
      if (g.grade === null && t - g.start <= w) out.push(g.midi)
    }
    return out
  }

  press(midi: number, t: number, rate: number): { target: Target; grade: Grade; error: number } | null {
    const target = this.find(midi, t, rate)
    if (!target) {
      this.stats.stray++
      if (this.strayBreaksCombo) this.stats.combo = 0
      return null
    }
    const error = (t - target.start) / rate
    const grade = gradeFor(Math.abs(error) - 1e-9)
    this.stats.errorSum += error
    this.apply(target, grade)
    return { target, grade, error }
  }

  /** 지나간 노트를 MISS 처리하고 새로 놓친 것들을 돌려준다 */
  sweep(t: number, rate: number): Target[] {
    const missed: Target[] = []
    const w = WINDOWS.GOOD * rate
    while (this.missIdx < this.targets.length && t - this.targets[this.missIdx].start > w) {
      const g = this.targets[this.missIdx++]
      if (g.grade === null) { this.apply(g, 'MISS'); missed.push(g) }
    }
    return missed
  }

  private apply(target: Target, grade: Grade) {
    target.grade = grade
    const s = this.stats
    s[grade]++
    s.judged++
    s.combo = grade === 'MISS' ? 0 : s.combo + 1
    s.maxCombo = Math.max(s.maxCombo, s.combo)
    const sum = s.PERFECT * WEIGHT.PERFECT + s.GREAT * WEIGHT.GREAT + s.GOOD * WEIGHT.GOOD
    s.accuracy = (sum / s.judged) * 100
    // 만점 1,000,000 = 정확도 90만 + 최대 콤보 10만
    s.score = Math.round((900000 * sum + 100000 * s.maxCombo) / s.total)
  }
}

export function rank(s: Stats): string {
  if (s.total && s.PERFECT === s.total) return 'SSS'
  if (s.accuracy >= 97) return 'SS'
  if (s.accuracy >= 93) return 'S'
  if (s.accuracy >= 85) return 'A'
  if (s.accuracy >= 75) return 'B'
  if (s.accuracy >= 60) return 'C'
  return 'D'
}

/** 연습 모드: 화음(30ms 안의 음)을 다 누를 때까지 멈추는 관문 */
export class PracticeGate {
  private idx = 0
  groups: { time: number; targets: Target[] }[] = []
  wrong = 0
  /** 한 번도 틀리지 않고 통과한 그룹 수 */
  clean = 0
  private dirty = false

  constructor(targets: Target[]) {
    for (const t of targets) {
      const g = this.groups[this.groups.length - 1]
      if (g && t.start - g.time <= 0.03) g.targets.push(t)
      else this.groups.push({ time: t.start, targets: [t] })
    }
  }

  get done() { return this.idx }
  get total() { return this.groups.length }
  /** 다음 관문 시각. 모두 끝났으면 Infinity */
  get time() { return this.groups[this.idx]?.time ?? Infinity }
  get waiting(): Target[] { return this.groups[this.idx]?.targets.filter(t => t.grade === null) ?? [] }

  /** early: 관문보다 얼마나 미리 눌러도 인정할지(곡 시간 초) */
  press(midi: number, t: number, early: number): Target | 'wrong' | 'ignored' {
    const g = this.groups[this.idx]
    if (!g) return 'ignored'
    const near = t >= g.time - early
    const hit = near ? g.targets.find(x => x.grade === null && x.midi === midi) : undefined
    if (!hit) {
      // 이미 맞힌 화음 구성음을 다시 누른 것은 오답으로 세지 않는다
      if (near && g.targets.some(x => x.midi === midi)) return 'ignored'
      this.wrong++
      this.dirty = true
      return 'wrong'
    }
    hit.grade = 'PERFECT'
    if (g.targets.every(x => x.grade !== null)) {
      if (!this.dirty) this.clean++
      this.dirty = false
      this.idx++
    }
    return hit
  }
}
