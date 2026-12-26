import { describe, expect, it } from 'vitest'
import { Judge, buildTargets, gradeFor } from '../src/game/judge'
import { GameSession, type Mode, type SessionOptions } from '../src/game/session'
import { MidiStreamParser } from '../src/input/midiStream'
import type { Song } from '../src/midi/types'

const song = (list: [midi: number, start: number, track?: number][]): Song => ({
  title: 't', format: 1, warnings: [], tempos: [{ tick: 0, time: 0, bpm: 120 }],
  duration: Math.max(...list.map(n => n[1])) + 0.4,
  notes: list.map(([midi, start, track = 0]) => ({ midi, start, end: start + 0.4, soundEnd: start + 0.4, vel: 0.6, track })).sort((a, b) => a.start - b.start),
  tracks: [], beats: Array.from({ length: 12 }, (_, i) => ({ time: i * 0.5, down: i % 4 === 0 })),
})

/** now()와 perf 시각(ms)을 같은 축으로 두는 가짜 시계 */
function rig(s: Song, mode: Mode, o: Partial<SessionOptions> = {}, latency = 0) {
  let t = 100
  const played: [number, number][] = []
  const clicks: number[] = []
  const g = new GameSession(s, { mode, roles: ['play', 'auto'], rate: 1, loop: null, offset: 0, metronome: false, strayBreaksCombo: false, ...o },
    { now: () => t, at: ms => ms / 1000, latency: () => latency },
    { schedule: (m, _v, w) => void played.push([m, w]), click: w => void clicks.push(w), stopScheduled: () => {} })
  const run = (sec: number) => { for (const end = t + sec; t < end - 1e-9;) { t = Math.min(end, t + 0.01); g.tick() } }
  /** 곡 위치 pos까지 진행 */
  const until = (pos: number) => run((pos - g.position()) / g.opt.rate)
  return { g, run, until, played, clicks, press: (m: number) => g.press(m, t * 1000), now: () => t }
}

describe('판정', () => {
  it('판정 경계', () => {
    expect([0.045, 0.046, 0.09, 0.14, 0.141].map(gradeFor)).toEqual(['PERFECT', 'GREAT', 'GREAT', 'GOOD', 'MISS'])
  })
  it('콤보/정확도/점수, 만점은 1,000,000', () => {
    const j = new Judge(buildTargets(song([[60, 1], [62, 2]]).notes, () => true, 0, 99))
    j.press(60, 1, 1); j.press(62, 2.01, 1)
    expect(j.stats).toMatchObject({ PERFECT: 2, combo: 2, accuracy: 100, score: 1_000_000 })
  })
  it('빠른 연타에서 가장 가까운 노트를 고른다', () => {
    const j = new Judge(buildTargets(song([[60, 1], [60, 1.1]]).notes, () => true, 0, 99))
    expect(j.press(60, 1.09, 1)!.target.start).toBe(1.1)
    expect(j.press(60, 1.1, 1)!.target.start).toBe(1)
  })
})

describe('리듬 모드', () => {
  it('실시간 판정과 MISS, 반주는 제시간에 예약', () => {
    const r = rig(song([[60, 1], [62, 2], [64, 3], [40, 1, 1]]), 'rhythm')
    r.g.play()
    const zero = r.now() - r.g.position()
    r.until(1.0); expect(r.press(60)).toBeTruthy()
    r.until(2.07); r.press(62)
    r.until(3.2)
    expect(r.g.stats).toMatchObject({ PERFECT: 1, GREAT: 1, MISS: 1, combo: 0, maxCombo: 2, accuracy: 60 })
    expect(r.played).toHaveLength(1) // 내 파트는 자동 재생되지 않는다
    expect(r.played[0][0]).toBe(40)
    expect(r.played[0][1]).toBeCloseTo(zero + 1, 6)
    r.run(3); expect(r.g.state).toBe('finished')
  })
  it('0.5배속에서도 판정 범위는 실제 시간 기준', () => {
    const r = rig(song([[60, 1]]), 'rhythm', { rate: 0.5 })
    r.g.play(); r.until(1.05); r.press(60) // 곡 50ms = 실제 100ms
    expect(r.g.stats.GOOD).toBe(1)
  })
  it('출력 지연+오프셋만큼 화면/판정을 늦춘다', () => {
    const r = rig(song([[60, 1], [40, 1, 1]]), 'rhythm', { offset: 0.1 }, 0.05)
    r.g.play(); r.until(1)
    expect(r.now() - r.played[0][1]).toBeCloseTo(0.15, 6) // 예약 시각 + 150ms에 화면이 닿는다
    r.press(60); expect(r.g.stats.PERFECT).toBe(1)
  })
  it('A-B 구간 반복: 구간 밖 노트 제외, 돌 때마다 판정 초기화', () => {
    const r = rig(song([[60, 1], [62, 2], [64, 3]]), 'rhythm', { loop: { a: 1.5, b: 2.5 } })
    r.g.play(); r.until(2); r.press(62)
    expect(r.g.stats).toMatchObject({ total: 1, score: 1_000_000 })
    r.run(1); expect(r.g.loopCount).toBe(1)
    expect(r.g.lastLoopStats!.PERFECT).toBe(1)
    expect(r.g.stats.judged).toBe(0)
    r.until(2); r.press(62); expect(r.g.stats.PERFECT).toBe(1)
  })
  it('일시정지 후 재개해도 이미 친 노트는 유지', () => {
    const r = rig(song([[60, 1], [62, 2]]), 'rhythm')
    r.g.play(); r.until(1); r.press(60); r.until(1.5); r.g.pause(); r.run(5); r.g.play()
    expect(r.g.position()).toBeCloseTo(0.3)
    r.until(2); r.press(62)
    expect(r.g.stats).toMatchObject({ PERFECT: 2, MISS: 0 })
  })
  it('재생 중 속도를 바꿔도 위치가 튀지 않는다', () => {
    const r = rig(song([[60, 1], [62, 9]]), 'rhythm', {}, 0.08)
    r.g.play(); r.until(2); r.g.setRate(0.25)
    expect(r.g.position()).toBeCloseTo(2); r.run(1); expect(r.g.position()).toBeCloseTo(2.25)
  })
})

describe('연습(대기) 모드', () => {
  it('화음을 다 누를 때까지 멈추고, 그동안 반주도 멈춘다', () => {
    const r = rig(song([[60, 1], [64, 1], [67, 2], [40, 1, 1], [41, 1.5, 1]]), 'practice')
    r.g.play(); r.run(20)
    expect(r.g.frozen).toBe(true); expect(r.g.position()).toBe(1); expect(r.played).toEqual([])
    r.press(61); expect(r.g.gate!.wrong).toBe(1); expect(r.g.frozen).toBe(true)
    r.press(60); r.run(1); expect(r.g.position()).toBe(1)
    r.press(64); expect(r.g.frozen).toBe(false)
    expect(r.played.map(p => p[0])).toEqual([40]) // 누른 순간 반주가 함께 울린다
    r.run(0.6); expect(r.played.map(p => p[0])).toEqual([40, 41])
    r.run(9); expect(r.g.position()).toBe(2)
    r.press(67); r.run(3); expect(r.g.state).toBe('finished'); expect(r.g.gate!.clean).toBe(1)
  })
  it('조금 미리 눌러도 인정', () => {
    const r = rig(song([[60, 1], [62, 3]]), 'practice')
    r.g.play(); r.until(0.8); expect(r.press(60)).toBeTruthy()
    r.until(1.5); expect(r.g.position()).toBeCloseTo(1.5)
  })
})

describe('감상 모드', () => {
  it('모든 노트를 한 번씩 정확한 간격으로 연주하고 메트로놈을 친다', () => {
    const r = rig(song([[60, 1], [62, 2], [40, 1.5, 1]]), 'listen', { rate: 1.5, metronome: true })
    r.g.play(); r.run(6)
    expect(r.played.map(p => p[0])).toEqual([60, 40, 62])
    expect(r.played[2][1] - r.played[0][1]).toBeCloseTo(1 / 1.5, 6)
    expect(r.clicks[1] - r.clicks[0]).toBeCloseTo(0.5 / 1.5, 6)
    expect(r.g.state).toBe('finished')
  })
})

describe('MIDI 스트림', () => {
  it('러닝 스테이터스, 쪼개진 패킷, 실시간 바이트, SysEx', () => {
    const out: unknown[] = []
    const p = new MidiStreamParser(m => out.push(m))
    p.push([0x90, 60, 0xfe, 127, 62]); p.push([0, 0xf0, 1, 2, 3, 0xf7, 0xb0, 64, 127])
    expect(out).toEqual([{ type: 'on', midi: 60, vel: 1 }, { type: 'off', midi: 62 }, { type: 'pedal', down: true }])
  })
})
