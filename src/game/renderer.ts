import type { Note, Role, Song } from '../midi/types'
import type { RangeMode } from '../storage/settings'
import { FULL_VIEW, HIGH, isBlack, KeyLayout, LOW, viewFor, type View } from './keyboard'
import type { Grade } from './judge'
import { Effects, type Motion } from './effects'
import type { GameSession } from './session'
import { themeOf, type Theme } from './themes'

/** 트랙별 색: 오른손·왼손은 테마의 두 주색, 나머지는 순서대로 */
export function trackColors(song: Song, theme: Theme): string[] {
  let i = 0
  const melodic = song.tracks.filter(t => !t.drum).length
  return song.tracks.map(t => t.hand === 'R' ? theme.right : t.hand === 'L' ? theme.left : melodic === 1 ? theme.right : theme.extra[i++ % theme.extra.length])
}
export const GRADE_COLOR: Record<Grade | 'WRONG', string> = {
  PERFECT: '#fff27a', GREAT: '#5dffb0', GOOD: '#6cb8ff', MISS: '#ff5470', WRONG: '#ff5470',
}
const FONT = 'system-ui, sans-serif'
const NAMES = ['C', '', 'D', '', 'E', 'F', '', 'G', '', 'A', '', 'B']

const mix = (hex: string, k: number) => {
  const n = parseInt(hex.slice(1), 16)
  return `rgb(${[16, 8, 0].map(s => Math.round(((n >> s) & 255) * k)).join(',')})`
}

export interface RenderOptions { hiSpeed: number; range: RangeMode; labels: boolean; theme: string; motion: Motion }

export class Renderer {
  layout = new KeyLayout(FULL_VIEW, 100)
  keyTop = 0
  private g: CanvasRenderingContext2D
  private w = 0
  private h = 0
  private dpr = 1
  private notes: Note[]
  /** 앞쪽 노트들의 최대 end (긴 노트를 놓치지 않는 시작점 탐색용) */
  private maxEnd: Float64Array
  private colors: string[]
  private darks: string[]
  private fx: Effects
  private theme: Theme
  private lastT = 0
  private wasPressed = new Set<number>()
  private seenFeedback = 0
  private fixedView: View = FULL_VIEW
  private view: View | null = null
  private viewKey = ''
  private last = 0
  private bg: CanvasGradient | null = null

  constructor(private canvas: HTMLCanvasElement, private song: Song, theme: string) {
    this.g = canvas.getContext('2d', { alpha: false, desynchronized: true }) ?? canvas.getContext('2d')!
    this.notes = song.notes
    this.maxEnd = new Float64Array(this.notes.length)
    let m = 0
    this.notes.forEach((n, i) => { m = Math.max(m, n.end); this.maxEnd[i] = m })
    this.theme = themeOf(theme)
    this.fx = new Effects(this.g, this.theme)
    this.colors = trackColors(song, this.theme)
    this.darks = this.colors.map(c => mix(c, 0.62))
  }

  resize() {
    const r = this.canvas.getBoundingClientRect()
    if (!r.width || !r.height) return
    this.dpr = Math.min(2, window.devicePixelRatio || 1)
    this.w = r.width
    this.h = r.height
    this.canvas.width = Math.round(r.width * this.dpr)
    this.canvas.height = Math.round(r.height * this.dpr)
    this.keyTop = Math.round(this.h - Math.min(210, Math.max(84, this.h * 0.32)))
    this.paintSky()
    this.viewKey = ''
  }
  private paintSky() {
    this.bg = this.g.createLinearGradient(0, 0, 0, this.keyTop)
    this.theme.sky.forEach((c, i) => this.bg!.addColorStop(i, c))
  }
  private setTheme(id: string) {
    const t = themeOf(id)
    if (t === this.theme) return
    this.theme = t
    this.colors = trackColors(this.song, t)
    this.darks = this.colors.map(c => mix(c, 0.62))
    this.fx.setTheme(t)
    this.paintSky()
  }

  /** 화면 좌표 → 건반 */
  keyAt(x: number, y: number): number | null {
    if (y < this.keyTop - 36 || y > this.h) return null
    return this.layout.hit(x, y < this.keyTop + (this.h - this.keyTop) * 0.62)
  }

  private updateView(roles: Role[], mode: RangeMode, t: number, ahead: number, dt: number) {
    const minW = Math.max(10, Math.min(18, Math.round(this.w / 46)))
    const key = `${mode}|${roles}|${minW}`
    if (key !== this.viewKey) {
      this.viewKey = key
      let lo = 128, hi = 0
      const want = (r: Role) => mode === 'song' ? r !== 'off' : r === 'play'
      const has = roles.some(want)
      for (const n of this.notes) {
        if (this.song.tracks[n.track].drum || n.midi < LOW || n.midi > HIGH || !(has ? want(roles[n.track]) : true)) continue
        lo = Math.min(lo, n.midi); hi = Math.max(hi, n.midi)
      }
      this.fixedView = mode === 'full' || lo > hi ? FULL_VIEW : viewFor(lo, hi, minW)
      this.view = null
    }
    let goal = this.fixedView
    if (mode === 'follow') {
      let lo = 128, hi = 0
      const anyMine = roles.includes('play')
      for (let i = this.firstVisible(t); i < this.notes.length && this.notes[i].start < t + ahead * 1.3; i++) {
        const n = this.notes[i]
        if (n.end < t || n.midi < LOW || n.midi > HIGH || (anyMine ? roles[n.track] !== 'play' : roles[n.track] === 'off')) continue
        lo = Math.min(lo, n.midi); hi = Math.max(hi, n.midi)
      }
      const cur = this.goalView
      if (lo <= hi) {
        const need = viewFor(lo, hi, 1)
        // 지금 범위 안에 다 들어오고 지나치게 넓지 않으면 그대로 둬서 건반이 자주 움직이지 않게 한다
        const fits = cur && need.off >= cur.off && need.off + need.count <= cur.off + cur.count && cur.count <= Math.max(minW, need.count) + 8
        this.goalView = fits ? cur : viewFor(lo - 2, hi + 2, minW)
      }
      goal = this.goalView ?? this.fixedView
    }
    if (!this.view) this.view = { ...goal }
    else {
      const k = 1 - Math.exp(-dt * 7)
      this.view.off += (goal.off - this.view.off) * k
      this.view.count += (goal.count - this.view.count) * k
      if (Math.abs(goal.off - this.view.off) < 0.005 && Math.abs(goal.count - this.view.count) < 0.005) this.view = { ...goal }
    }
    this.layout = new KeyLayout(this.view, this.w)
  }
  private goalView: View | null = null

  private firstVisible(t: number) {
    let lo = 0, hi = this.notes.length
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.maxEnd[m] < t) lo = m + 1; else hi = m }
    return lo
  }

  private box(x: number, y: number, w: number, h: number, r: number) {
    this.g.beginPath()
    if (this.g.roundRect) this.g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2))
    else this.g.rect(x, y, w, h) // Chrome 99 미만 WebView
    this.g.fill()
  }

  draw(s: GameSession, pressed: ReadonlyMap<number, boolean>, o: RenderOptions) {
    if (!this.w) return
    this.setTheme(o.theme)
    const { g, w, h, keyTop } = this
    const now = performance.now()
    const dt = Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    const t = s.position()
    const { roles, rate, loop, mode } = s.opt
    const theme = this.theme
    this.fx.step(dt)
    // 되감기나 건너뛰기는 타건으로 보지 않는다
    const from = s.state === 'playing' && t > this.lastT && t - this.lastT < 0.25 ? this.lastT : t
    this.lastT = t
    const ahead = (3 / o.hiSpeed) * rate
    const pps = keyTop / ahead
    this.updateView(roles, o.range, t, ahead, dt)
    const L = this.layout
    const yOf = (time: number) => keyTop - (time - t) * pps

    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    g.fillStyle = this.bg!
    g.fillRect(0, 0, w, keyTop)
    this.fx.background(o.motion, w, keyTop, now, dt)

    // 레인: 검은건반 음영 + 옥타브 경계
    for (let m = LOW; m <= HIGH; m++) {
      if (!L.visible(m)) continue
      if (isBlack(m)) { g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(L.x(m), 0, L.blackW, keyTop) }
      else if (m % 12 === 0 || m % 12 === 5) { g.fillStyle = `rgba(${theme.lane},${m % 12 ? 0.07 : 0.2})`; g.fillRect(L.x(m), 0, 1, keyTop) }
    }
    // 박자선
    const beats = this.song.beats
    let bi = 0, bh = beats.length
    while (bi < bh) { const m = (bi + bh) >> 1; if (beats[m].time < t) bi = m + 1; else bh = m }
    for (let i = bi; i < beats.length && beats[i].time < t + ahead; i++) {
      g.fillStyle = `rgba(${theme.lane},${beats[i].down ? 0.24 : 0.07})`
      g.fillRect(0, yOf(beats[i].time), w, 1)
    }

    // ── 노트
    const active = new Map<number, string>()
    const tint = new Map<number, string>() // 지금 칠 노트의 색: 직접 쳐도 그 색으로 불꽃이 난다
    const onsets: Note[] = []
    const first = this.firstVisible(t)
    let count = 0
    for (let i = first; i < this.notes.length && this.notes[i].start < t + ahead; i++) count++
    const fancy = count < 500
    for (let i = first; i < this.notes.length; i++) {
      const n = this.notes[i]
      if (n.start >= t + ahead) break
      const role = roles[n.track]
      if (n.end < t || role === 'off' || !L.visible(n.midi)) continue
      const outside = loop && (n.start < loop.a || n.start >= loop.b)
      const auto = role === 'auto' || mode === 'listen'
      const color = this.colors[n.track]
      const sounding = n.start <= t && !outside
      if (!outside && n.start <= t + 0.15 * rate) tint.set(n.midi, color)
      if (sounding && auto) {
        active.set(n.midi, color)
        if (n.start > from) onsets.push(n)
      }
      const x = L.x(n.midi) + 1, nw = Math.max(2, L.w(n.midi) - 2)
      const y1 = Math.min(keyTop, yOf(n.start)), y0 = Math.max(-20, yOf(n.end))
      const nh = Math.max(4, y1 - y0 - 1)
      g.globalAlpha = outside ? 0.12 : auto && mode !== 'listen' ? 0.4 : 1
      if (fancy && !outside) {
        const a = g.globalAlpha
        g.fillStyle = color
        g.globalAlpha = a * (sounding ? 0.4 : 0.13)
        this.box(x - 4, y0 - 4, nw + 8, nh + 8, 8)
        g.globalAlpha = a
      }
      g.fillStyle = isBlack(n.midi) ? this.darks[n.track] : color
      this.box(x, y0, nw, nh, 5)
      if (fancy && nw > 7) {
        g.globalAlpha *= 0.45
        g.fillStyle = '#fff'
        this.box(x + 2, y1 - Math.min(5, nh), nw - 4, Math.min(3, nh), 2) // 치는 지점 하이라이트
        if (sounding && o.motion !== 'off') { // 소리 나는 동안 노트 속이 달아오른다
          g.globalAlpha *= 0.6 + 0.3 * Math.sin(now / 60)
          this.box(x + nw * 0.3, y0 + 3, nw * 0.4, nh - 4, 4)
        }
      }
    }
    g.globalAlpha = 1

    // A-B 구간선
    if (loop) for (const [time, label] of [[loop.a, 'A'], [loop.b, 'B']] as const) {
      const y = yOf(time)
      if (y < 0 || y > keyTop) continue
      g.fillStyle = '#ffe14d'
      g.fillRect(0, y - 1, w, 2)
      g.font = `700 13px ${FONT}`
      g.textAlign = 'left'
      g.fillText(label, 6, y - 5)
    }

    // ── 건반 색 결정
    const hint = new Set<number>()
    if (s.gate && s.state === 'playing') for (const x of s.gate.waiting) if (x.start - t < 0.35 * rate) hint.add(x.midi)
    const colorOf = new Map<number, string>(active)
    for (const [m, good] of pressed) colorOf.set(m, good || mode === 'listen' ? '#fff27a' : '#ff5470')

    // ── 타건 연출
    const fx = this.fx
    const strike = (m: number, c: string, v: number) => {
      if (L.visible(m)) fx.hit(o.motion, m, L.center(m), keyTop, L.w(m), c, v)
    }
    for (const n of onsets) strike(n.midi, this.colors[n.track], n.vel)
    for (const [m, good] of pressed) if (good && !this.wasPressed.has(m)) strike(m, tint.get(m) ?? theme.right, 0.8)
    this.wasPressed = new Set(pressed.keys())
    g.globalCompositeOperation = 'lighter'
    for (const [m, c] of colorOf) {
      if (!L.visible(m)) continue
      const wrong = pressed.get(m) === false && mode !== 'listen'
      const color = wrong ? c : tint.get(m) ?? c
      fx.beam(wrong ? 'off' : o.motion, L.x(m), L.w(m), keyTop, color, now)
      if (!wrong && s.state === 'playing') fx.hold(o.motion, L.center(m), keyTop, L.w(m), color, dt)
    }
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'

    // ── 건반
    const kh = h - keyTop, blackH = kh * 0.62, pulse = 0.55 + 0.45 * Math.sin(now / 130)
    g.fillStyle = '#04050c'
    g.fillRect(0, keyTop, w, kh)
    const paint = (m: number, base: string, hh: number) => {
      const x = L.x(m), kw = L.w(m)
      g.fillStyle = base
      this.box(x + 0.5, keyTop + 2, kw - 1, hh - 2, isBlack(m) ? 3 : 4)
      const c = colorOf.get(m)
      if (c) { g.fillStyle = c; g.globalAlpha = 0.88; this.box(x + 0.5, keyTop + 2, kw - 1, hh - 2, 4); g.globalAlpha = 1 }
      else if (hint.has(m)) { g.fillStyle = '#5dffb0'; g.globalAlpha = 0.35 + 0.5 * pulse; this.box(x + 0.5, keyTop + 2, kw - 1, hh - 2, 4); g.globalAlpha = 1 }
    }
    for (let m = LOW; m <= HIGH; m++) if (!isBlack(m) && L.visible(m)) {
      paint(m, theme.white, kh)
      if (o.labels && (L.whiteW > 24 || m % 12 === 0)) {
        g.fillStyle = m % 12 === 0 ? '#3a4170' : '#8b92b8'
        g.font = `600 ${Math.min(12, Math.max(8, L.whiteW * 0.5))}px ${FONT}`
        g.textAlign = 'center'
        g.fillText(NAMES[m % 12] + (m % 12 === 0 ? Math.floor(m / 12) - 1 : ''), L.center(m), h - 7)
      }
    }
    for (let m = LOW; m <= HIGH; m++) if (isBlack(m) && L.visible(m)) paint(m, theme.black, blackH)

    // 건반으로 번지는 빛과 판정선
    g.globalCompositeOperation = 'lighter'
    for (const [m, c] of colorOf) if (L.visible(m) && (pressed.get(m) !== false || mode === 'listen')) fx.spill(o.motion, L.x(m), L.w(m), keyTop, kh, tint.get(m) ?? c)
    g.globalCompositeOperation = 'source-over'
    g.fillStyle = theme.right
    for (const [half, alpha] of o.motion === 'off' ? [[4, 0.25]] : [[11, 0.1], [7, 0.16], [4, 0.3]]) { g.globalAlpha = alpha + fx.energy * 0.12; g.fillRect(0, keyTop - half, w, half * 2) }
    g.globalAlpha = 1
    g.fillStyle = theme.line
    g.fillRect(0, keyTop - 1, w, 2)

    this.effects(s, now, dt, o)
    this.hud(s, now)
  }

  private effects(s: GameSession, now: number, dt: number, o: RenderOptions) {
    const { g, keyTop, layout: L } = this
    for (const f of s.feedback) if (f.at > this.seenFeedback && f.kind === 'PERFECT' && L.visible(f.midi)) this.fx.hit(o.motion, f.midi, L.center(f.midi), keyTop, L.w(f.midi), GRADE_COLOR.PERFECT, 0.25)
    this.seenFeedback = now
    this.fx.draw(dt)
    // 건반 위 판정 표시
    g.textAlign = 'center'
    g.font = `800 11px ${FONT}`
    for (const f of s.feedback) {
      const age = (now - f.at) / 450
      if (age > 1) continue
      g.globalAlpha = 1 - age
      g.fillStyle = GRADE_COLOR[f.kind]
      g.fillText(f.kind === 'WRONG' ? '✕' : f.kind, Math.min(this.w - 28, Math.max(28, L.center(f.midi))), keyTop - 14 - age * 24)
    }
    g.globalAlpha = 1
  }

  private hud(s: GameSession, now: number) {
    const { g, w, keyTop } = this
    if (s.state === 'finished') return
    const cy = keyTop * 0.36
    g.textAlign = 'center'
    const text = (str: string, x: number, y: number, size: number, color: string, weight = 800) => {
      g.font = `${weight} ${size}px ${FONT}`
      g.lineWidth = 3
      g.strokeStyle = 'rgba(5,6,15,.75)'
      g.strokeText(str, x, y)
      g.fillStyle = color
      g.fillText(str, x, y)
    }
    if (s.judge) {
      const st = s.judge.stats
      if (st.combo > 1) {
        const lastHit = s.feedback[s.feedback.length - 1]
        const pop = lastHit ? Math.max(0, 1 - (now - lastHit.at) / 120) : 0
        text(String(st.combo), w / 2, cy, Math.round(38 + pop * 8), '#fff')
        text('COMBO', w / 2, cy + 17, 11, '#8fa2ff', 700)
      }
      const f = s.feedback[s.feedback.length - 1]
      if (f && now - f.at < 500) {
        g.globalAlpha = 1 - (now - f.at) / 500
        text(f.kind, w / 2, cy + 46, 22, GRADE_COLOR[f.kind])
        if (f.kind !== 'PERFECT' && f.kind !== 'MISS') text(f.error > 0 ? '느림' : '빠름', w / 2, cy + 62, 11, '#c9d0f5', 600)
        g.globalAlpha = 1
      }
      g.textAlign = 'right'
      text(st.score.toLocaleString(), w - 12, 26, 20, '#fff')
      text(`${st.accuracy.toFixed(2)}%`, w - 12, 43, 13, this.theme.right, 700)
      g.textAlign = 'left'
      let y = 20
      for (const k of ['PERFECT', 'GREAT', 'GOOD', 'MISS'] as const) { text(`${k} ${st[k]}`, 12, y, 11, GRADE_COLOR[k], 700); y += 14 }
    } else if (s.gate) {
      g.textAlign = 'right'
      text(`${s.gate.done} / ${s.gate.total}`, w - 12, 24, 16, '#fff')
      text(`오답 ${s.gate.wrong}`, w - 12, 41, 12, GRADE_COLOR.WRONG, 700)
      if (s.frozen) { g.textAlign = 'center'; text('초록색 건반을 누르세요', w / 2, cy, 17, '#5dffb0', 700) }
    }
    // 시작/반복 전 카운트다운
    const wait = (Math.max(s.from, s.from === 0 ? this.notes[0].start : 0) - s.position()) / s.opt.rate
    if (s.state === 'playing' && wait > 0 && wait <= 2 && s.opt.mode !== 'listen') {
      g.textAlign = 'center'
      text(String(Math.ceil(wait / 0.667)), w / 2, cy + 6, 54, '#fff')
    }
  }
}
