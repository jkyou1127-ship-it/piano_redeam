import type { Shape, Theme } from './themes'

export type Motion = 'off' | 'normal' | 'full'

interface Particle { x: number; y: number; vx: number; vy: number; life: number; fade: number; size: number; color: string; spin: number }
/** 건반에서 피어올라 휘어지며 흐르는 불꽃 줄기 */
interface Ribbon { pts: number[]; angle: number; speed: number; turn: number; seed: number; age: number; span: number; width: number; color: string; clock: number }
interface Drift { x: number; y: number; size: number; phase: number; color: string }

const LIMIT = { off: { dust: 0, ribbons: 0 }, normal: { dust: 110, ribbons: 18 }, full: { dust: 260, ribbons: 56 } }
const TRAIL = 42, TICK = 1 / 45
const rnd = (a: number, b: number) => a + Math.random() * (b - a)

/** 이어 붙일 수 있는 불길 무늬. 테마마다 한 번만 만들고, 두 겹을 다른 속도로 흘려 타오르게 보인다 */
function flameTexture(colors: string[]): HTMLCanvasElement {
  const N = 192, G = 64
  const c = document.createElement('canvas')
  c.width = c.height = N
  const g = c.getContext('2d')!, img = g.createImageData(N, N)
  const grid = Float32Array.from({ length: G * G }, () => Math.random())
  const noise = (x: number, y: number, period: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy)
    const at = (i: number, j: number) => grid[(((j % period) + period) % period) * G + (((i % period) + period) % period)]
    const a = at(xi, yi), b = at(xi, yi + 1)
    const top = a + (at(xi + 1, yi) - a) * u, bottom = b + (at(xi + 1, yi + 1) - b) * u
    return top + (bottom - top) * v
  }
  const rgb = colors.map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)))
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N
    const wx = noise(u * 4, v * 4, 4) * 1.6, wy = noise(u * 4 + 9, v * 4 + 5, 4) * 1.6 // 무늬를 비틀어 혀처럼 말리게
    let sum = 0, amp = 0.55
    for (let p = 4; p <= 32; p *= 2) { sum += amp * (1 - Math.abs(2 * noise(u * p + wx, v * p + wy, p) - 1)); amp *= 0.5 }
    const heat = Math.max(0, Math.min(1, (sum - 0.5) * 2.1)) ** 1.9
    const k = heat * (rgb.length - 1), i = Math.min(rgb.length - 2, Math.floor(k)), f = k - i, o = (y * N + x) * 4
    for (let j = 0; j < 3; j++) img.data[o + j] = rgb[i][j] + (rgb[i + 1][j] - rgb[i][j]) * f
    img.data[o + 3] = 255 * Math.min(1, heat * 1.5)
  }
  g.putImageData(img, 0, 0)
  return c
}

export class Effects {
  particles: Particle[] = []
  ribbons: Ribbon[] = []
  private drift: Drift[] = []
  private glows = new Map<string, HTMLCanvasElement>()
  private beams = new Map<string, HTMLCanvasElement>()
  private flame: HTMLCanvasElement | null = null
  /** 음이름(도~시)별 원의 가시 길이 0~1 */
  spikes = new Float32Array(12)
  /** 최근 연주의 세기 0~1. 화음과 빠른 연타에서 올라가고 금방 가라앉는다 */
  energy = 0
  private smooth = 1 / 60
  /** 기기가 느리면 스스로 줄인다 */
  quality = 1

  constructor(private g: CanvasRenderingContext2D, private theme: Theme) {}

  setTheme(t: Theme) {
    this.theme = t
    this.particles = []
    this.ribbons = []
    this.drift = []
    this.flame = null
    this.glows.clear()
    this.beams.clear()
  }

  private sprite(cache: Map<string, HTMLCanvasElement>, color: string, w: number, h: number, stops: [number, string][], radial: boolean) {
    let c = cache.get(color)
    if (!c) {
      c = document.createElement('canvas')
      c.width = w; c.height = h
      const g = c.getContext('2d')!
      const r = radial ? g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2) : g.createLinearGradient(0, 0, 0, h)
      for (const [at, alpha] of stops) r.addColorStop(at, color + alpha)
      g.fillStyle = r
      g.fillRect(0, 0, w, h)
      cache.set(color, c)
    }
    return c
  }
  private glow(color: string) { return this.sprite(this.glows, color, 64, 64, [[0, 'ff'], [0.3, '70'], [0.65, '1c'], [1, '00']], true) }
  private beamOf(color: string) { return this.sprite(this.beams, color, 2, 128, [[0, '00'], [1, 'ff']], false) }

  private ribbon(motion: Motion, x: number, y: number, color: string, power: number) {
    if (this.ribbons.length >= LIMIT[motion].ribbons * this.quality) return
    this.ribbons.push({ pts: [x, y], angle: rnd(-0.75, 0.75), speed: rnd(110, 210) * (0.7 + power * 0.5), turn: rnd(1.6, 3.4), seed: rnd(0, 100), age: 0, span: rnd(1.9, 3.4), width: rnd(0.9, 2.2), color, clock: 0 })
  }
  private dust(motion: Motion, x: number, y: number, vx: number, vy: number, color: string) {
    if (this.particles.length < LIMIT[motion].dust * this.quality) this.particles.push({ x, y, vx, vy, life: 1, fade: rnd(0.7, 1.6), size: rnd(1, 2.6), color, spin: rnd(0, 6) })
  }

  /** 건반을 친 순간 */
  hit(motion: Motion, midi: number, x: number, y: number, width: number, color: string, power: number) {
    this.energy = Math.min(1, this.energy + 0.08 + power * 0.1)
    this.spikes[midi % 12] = Math.min(1, Math.max(this.spikes[midi % 12], 0.35 + power * 0.65))
    if (motion === 'off') return
    const full = motion === 'full'
    for (let i = full ? 3 : 1; i > 0; i--) this.ribbon(motion, x + rnd(-0.5, 0.5) * width, y, color, power)
    for (let i = Math.round((full ? 9 : 5) * (0.4 + power)); i > 0; i--) this.dust(motion, x + rnd(-0.4, 0.4) * width, y, rnd(-90, 90), rnd(-300, -70) * (0.6 + power * 0.6), i % 4 ? color : this.theme.line)
  }
  /** 소리가 이어지는 동안 */
  hold(motion: Motion, x: number, y: number, width: number, color: string, dt: number) {
    if (motion === 'off') return
    const k = (motion === 'full' ? 1 : 0.35) * this.quality * dt
    if (Math.random() < k * 3) this.ribbon(motion, x + rnd(-0.5, 0.5) * width, y, color, 0.4)
    if (Math.random() < k * 14) this.dust(motion, x + rnd(-0.5, 0.5) * width, y, rnd(-30, 30), rnd(-190, -60), color)
  }

  step(dt: number) {
    this.smooth += (dt - this.smooth) * 0.03
    if (this.smooth > 1 / 42) this.quality = Math.max(0.3, this.quality - dt * 0.25)
    else if (this.smooth < 1 / 54) this.quality = Math.min(1, this.quality + dt * 0.08)
    this.energy *= Math.exp(-dt * 1.8)
    for (let i = 0; i < 12; i++) this.spikes[i] *= Math.exp(-dt * 5)
  }

  /** 불타는 배경, 떠다니는 입자, 화음에 맞춰 가시가 솟는 원 */
  background(motion: Motion, w: number, bottom: number, now: number, dt: number) {
    if (motion === 'off') return
    const { g } = this, { ambient: a } = this.theme
    g.save()
    g.beginPath()
    g.rect(0, 0, w, bottom)
    g.clip()
    g.globalCompositeOperation = 'lighter'
    this.flame ??= flameTexture(this.theme.flame)
    const layer = (size: number, speed: number, sway: number, alpha: number) => {
      const y0 = -((now / 1000 * speed) % size), x0 = -size * 0.2 + Math.sin(now / 3100 + sway) * size * 0.05
      g.globalAlpha = alpha
      for (let y = y0; y < bottom; y += size) for (let x = x0; x < w; x += size) g.drawImage(this.flame!, x, y, size + 1, size + 1)
    }
    const heat = motion === 'full' ? 0.4 + this.energy * 0.4 : 0.26
    const size = Math.max(w * 0.62, bottom)
    layer(size, 26, 0, heat)
    if (motion === 'full' && this.quality > 0.5) layer(size * 0.61, 61, 2, heat * 0.6)

    const want = Math.round(a.count * (motion === 'full' ? 1 : 0.5) * this.quality)
    while (this.drift.length < want) this.drift.push({ x: Math.random(), y: Math.random(), size: rnd(0.6, 1.4), phase: rnd(0, 6.28), color: a.colors[this.drift.length % a.colors.length] })
    this.drift.length = want
    const speed = a.speed * (1 + this.energy * 2)
    for (const d of this.drift) {
      d.y += speed * d.size * dt / bottom
      d.x += Math.sin(now / 1700 + d.phase) * 0.012 * dt
      if (d.y > 1.03) { d.y = -0.03; d.x = Math.random() } else if (d.y < -0.03) { d.y = 1.03; d.x = Math.random() }
      g.globalAlpha = 0.3 + 0.2 * Math.sin(now / 600 + d.phase * 3)
      this.shape(a.shape, d.x * w, d.y * bottom, d.size * (a.shape === 'petal' ? 3.4 : a.shape === 'bubble' ? 3 : 1.5), d.color, now / 900 + d.phase, 0, speed)
    }
    g.restore()
    this.halo(w / 2, bottom * 0.42, Math.min(w, bottom) * 0.23)
  }

  private halo(cx: number, cy: number, r: number) {
    const { g, spikes } = this
    const loud = Math.min(1, this.energy * 1.3), R = r * (1 + loud * 0.07)
    const path = (scale: number) => {
      g.beginPath()
      for (let i = 0; i < 12; i++) { // 도가 맨 위, 시계 방향으로 반음씩
        const a = i * Math.PI / 6 - Math.PI / 2, half = 0.13
        g.arc(cx, cy, R * scale, a - Math.PI / 6 + half, a - half)
        const tip = R * (scale + spikes[i] * 0.62)
        g.lineTo(cx + Math.cos(a) * tip, cy + Math.sin(a) * tip)
        g.lineTo(cx + Math.cos(a + half) * R * scale, cy + Math.sin(a + half) * R * scale)
      }
      g.closePath()
    }
    g.lineJoin = 'miter'
    g.globalAlpha = 0.1 + loud * 0.14
    g.drawImage(this.glow(this.theme.right), cx - R * 2.1, cy - R * 2.1, R * 4.2, R * 4.2)
    path(1)
    g.globalAlpha = 0.22 + loud * 0.18
    g.fillStyle = this.theme.line
    g.arc(cx, cy, R * 0.9, 0, 6.284, true)
    g.fill('evenodd')
    g.globalAlpha = 1
  }

  /** 눌린 건반: 위로 빛기둥, 타점에 하얀 섬광 ('lighter' 상태에서 호출) */
  beam(motion: Motion, x: number, width: number, y: number, color: string, now: number) {
    const { g } = this
    g.globalAlpha = 0.5
    g.drawImage(this.beamOf(color), x, y - 110, width, 110)
    if (motion === 'off') return
    const cx = x + width / 2, r = Math.max(width * 2, 30) * (1 + 0.1 * Math.sin(now / 45 + x))
    g.globalAlpha = 0.8
    g.drawImage(this.glow(color), cx - r, y - r, r * 2, r * 2)
    g.globalAlpha = 0.9
    g.drawImage(this.glow('#ffffff'), cx - r * 0.55, y - r * 0.5, r * 1.1, r)
    g.globalAlpha = 0.5
    g.drawImage(this.glow('#ffffff'), cx - r * 1.5, y - 2.5, r * 3, 5) // 가로로 번지는 빛줄기
  }
  /** 건반 위로 쏟아지는 빛 (건반을 그린 뒤 호출) */
  spill(motion: Motion, x: number, width: number, y: number, depth: number, color: string) {
    if (motion === 'off') return
    const { g } = this, r = Math.max(width * 2.4, 40)
    g.globalAlpha = 0.62
    g.drawImage(this.glow(color), 0, 32, 64, 32, x + width / 2 - r, y, r * 2, depth * 0.85)
  }

  private shape(s: Shape, x: number, y: number, r: number, color: string, spin: number, vx: number, vy: number) {
    const { g } = this
    if (s === 'spark') {
      g.strokeStyle = color
      g.lineWidth = r
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(x - vx * 0.035, y - vy * 0.035)
      g.stroke()
    } else if (s === 'star') {
      const k = r * 2.4
      g.fillStyle = color
      g.fillRect(x - k, y - r * 0.22, k * 2, r * 0.44)
      g.fillRect(x - r * 0.22, y - k, r * 0.44, k * 2)
      g.fillRect(x - r * 0.5, y - r * 0.5, r, r)
    } else if (s === 'petal') {
      g.fillStyle = color
      g.beginPath()
      g.ellipse(x, y, r * 1.5, Math.max(0.3, r * 0.75 * Math.abs(Math.cos(spin * 0.7))), spin, 0, 6.283)
      g.fill()
    } else {
      g.strokeStyle = color
      g.lineWidth = 1.2
      g.beginPath()
      g.arc(x, y, r * 1.5, 0, 6.283)
      g.stroke()
    }
  }

  /** 불꽃 줄기와 불티 */
  draw(dt: number) {
    const { g } = this
    g.globalCompositeOperation = 'lighter'
    g.lineJoin = 'round'
    this.ribbons = this.ribbons.filter(r => {
      r.age += dt
      if (r.age > r.span) return false
      for (r.clock += dt; r.clock >= TICK; r.clock -= TICK) {
        const p = r.pts, x = p[p.length - 2], y = p[p.length - 1]
        r.angle += (Math.sin(r.age * r.turn * 2.1 + r.seed) + 0.7 * Math.sin(y * 0.021 + r.seed * 3)) * r.turn * TICK
        r.angle *= 0.975 // 결국 위로 향한다
        p.push(x + Math.sin(r.angle) * r.speed * TICK, y - Math.cos(r.angle) * r.speed * TICK)
        if (p.length > TRAIL * 2) p.splice(0, 2)
      }
      const p = r.pts, n = p.length / 2
      if (n < 3) return true
      const alpha = Math.min(1, (r.span - r.age) * 1.8)
      g.strokeStyle = r.color
      const line = (a: number, b: number) => {
        g.beginPath()
        g.moveTo(p[a * 2], p[a * 2 + 1])
        for (let i = a + 1; i <= b; i++) g.lineTo(p[i * 2], p[i * 2 + 1])
        g.stroke()
      }
      if (this.quality > 0.6) { g.lineWidth = r.width * 4; g.globalAlpha = alpha * 0.13; line(Math.floor(n * 0.15), Math.floor(n * 0.92)) }
      // 양 끝은 가늘고 흐리게, 가운데는 굵고 밝게
      for (let k = 0; k < 6; k++) {
        const a = Math.floor((n - 1) * k / 6), b = Math.floor((n - 1) * (k + 1) / 6), f = Math.sin((k + 0.7) / 6.6 * Math.PI)
        if (b <= a) continue
        g.lineWidth = r.width * (0.35 + 0.65 * f)
        g.globalAlpha = alpha * (0.22 + 0.72 * f)
        line(a, b)
      }
      return true
    })
    const soft = this.theme.shape === 'petal' || this.theme.shape === 'bubble'
    this.particles = this.particles.filter(p => {
      p.life -= dt * p.fade
      if (p.life <= 0) return false
      const drag = Math.exp(-dt * 1.7)
      p.vx = p.vx * drag + Math.sin(p.spin) * 60 * dt
      p.vy = p.vy * drag - 25 * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.spin += dt * 4
      g.globalAlpha = Math.min(1, p.life * 1.4)
      this.shape(this.theme.shape, p.x, p.y, p.size * (0.5 + p.life * 0.5) * (soft ? 1.7 : 1), p.color, p.spin, p.vx, p.vy)
      return true
    })
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
  }
}
