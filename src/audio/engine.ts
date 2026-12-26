import type { Clock, SoundSink } from '../game/session'

interface Voice { src: AudioBufferSourceNode; gain: GainNode; midi: number; startAt: number; scheduled: boolean }

const ROOTS = Array.from({ length: 30 }, (_, i) => 21 + i * 3)
const MAX_VOICES = 80
const LAYERS = [{ id: 'm', vel: 0.5 }, { id: 'f', vel: 0.78 }] as const

/** 샘플을 못 읽을 때를 위한 간단한 가산 합성 피아노 음 */
function synthBuffer(ctx: BaseAudioContext, midi: number): AudioBuffer {
  const sr = ctx.sampleRate
  const f = 440 * 2 ** ((midi - 69) / 12)
  const len = Math.floor(sr * 3)
  const buf = ctx.createBuffer(1, len, sr)
  const d = buf.getChannelData(0)
  for (let h = 1; h <= 8 && f * h < sr / 2; h++) {
    const amp = 0.25 / h ** 1.3
    const w = 2 * Math.PI * f * h * Math.sqrt(1 + 0.0004 * h * h) / sr
    const decay = (1.2 + h * 0.8) / sr
    for (let i = 0; i < len; i++) d[i] += amp * Math.sin(w * i) * Math.exp(-decay * i)
  }
  for (let i = 0; i < 64; i++) d[i] *= i / 64
  for (let i = 0; i < sr * 0.2; i++) d[len - 1 - i] *= i / (sr * 0.2)
  return buf
}

/** WebAudio 샘플러. 건반 입력은 즉시 재생, 자동 연주는 오디오 시계에 예약한다. */
export class PianoEngine implements Clock, SoundSink {
  readonly ctx: AudioContext
  private master: GainNode
  private clickGain: GainNode
  private buffers: Map<number, AudioBuffer>[] = [new Map(), new Map()]
  private synth = new Map<number, AudioBuffer>()
  private voices = new Set<Voice>()
  private held = new Map<number, Voice>()
  private sustained = new Set<number>()
  private pedal = false
  private clicks: AudioBuffer[]
  private drift: number | null = null
  loaded = false
  usingFallback = false

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' })
    const limiter = this.ctx.createDynamicsCompressor()
    limiter.threshold.value = -10
    limiter.knee.value = 6
    limiter.ratio.value = 12
    limiter.attack.value = 0.002
    limiter.release.value = 0.15
    limiter.connect(this.ctx.destination)
    this.master = this.ctx.createGain()
    this.master.connect(limiter)
    this.clickGain = this.ctx.createGain()
    this.clickGain.gain.value = 0.5
    this.clickGain.connect(this.ctx.destination)
    this.clicks = [1100, 1650].map(f => {
      const sr = this.ctx.sampleRate
      const b = this.ctx.createBuffer(1, Math.floor(sr * 0.05), sr)
      const d = b.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] = Math.sin(2 * Math.PI * f * i / sr) * Math.exp(-i / (sr * 0.01)) * 0.7
      return b
    })
  }

  async load(onProgress: (p: number) => void) {
    let done = 0
    let failed = 0
    const jobs = LAYERS.flatMap((l, li) => ROOTS.map(root => async () => {
      try {
        const res = await fetch(`samples/${l.id}${root}.ogg`)
        if (!res.ok) throw new Error(String(res.status))
        this.buffers[li].set(root, await this.ctx.decodeAudioData(await res.arrayBuffer()))
      } catch { failed++ }
      onProgress(++done / (ROOTS.length * LAYERS.length))
    }))
    // 저사양 기기에서 디코딩이 한꺼번에 몰리지 않도록 동시 6개
    await Promise.all(Array.from({ length: 6 }, async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await j() }))
    this.loaded = true
    this.usingFallback = failed > 0
  }

  /** 사용자 제스처 안에서 호출 */
  async resume() {
    if (this.ctx.state !== 'running') await this.ctx.resume().catch(() => {})
  }
  suspend() { void this.ctx.suspend() }

  setVolume(v: number) { this.master.gain.setTargetAtTime(v * 1.6, this.ctx.currentTime, 0.02) }

  // ── Clock: currentTime은 오디오 버퍼 단위로 계단식 증가하므로 performance 시계로 매끄럽게 보간한다
  at(perfMs: number): number {
    const raw = this.ctx.currentTime
    if (this.ctx.state !== 'running') { this.drift = null; return raw }
    const obs = raw - performance.now() / 1000
    if (this.drift === null || Math.abs(obs - this.drift) > 0.08) this.drift = obs
    else this.drift += (obs - this.drift) * 0.02
    return perfMs / 1000 + this.drift
  }
  now() { return this.at(performance.now()) }
  latency() {
    const l = this.ctx.outputLatency || this.ctx.baseLatency || 0
    return Math.min(0.3, Math.max(0, l))
  }

  // ── 발음
  private bufferFor(midi: number, vel: number): { buf: AudioBuffer; root: number; layerVel: number } {
    const root = Math.min(108, Math.max(21, 21 + Math.round((midi - 21) / 3) * 3))
    const first = vel > 0.64 ? 1 : 0
    for (const li of [first, 1 - first]) {
      const buf = this.buffers[li].get(root)
      if (buf) return { buf, root, layerVel: LAYERS[li].vel }
    }
    let buf = this.synth.get(root)
    if (!buf) this.synth.set(root, buf = synthBuffer(this.ctx, root))
    return { buf, root, layerVel: 0.6 }
  }

  private start(midi: number, vel: number, when: number, scheduled: boolean): Voice {
    const { buf, root, layerVel } = this.bufferFor(midi, vel)
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    src.playbackRate.value = 2 ** ((midi - root) / 12)
    const gain = this.ctx.createGain()
    gain.gain.value = Math.pow(Math.max(0.08, vel) / layerVel, 1.4)
    src.connect(gain)
    if (vel < 0.4) {
      const lp = this.ctx.createBiquadFilter() // 여린 음은 어둡게
      lp.type = 'lowpass'
      lp.frequency.value = 1200 + vel * 12000
      gain.connect(lp).connect(this.master)
    } else gain.connect(this.master)
    const v: Voice = { src, gain, midi, startAt: when, scheduled }
    this.voices.add(v)
    src.onended = () => { this.voices.delete(v); gain.disconnect() }
    src.start(when)
    if (this.voices.size > MAX_VOICES) {
      for (const old of this.voices) if (old.startAt <= this.ctx.currentTime) { this.kill(old, 0.03); break }
    }
    return v
  }

  private release(v: Voice, at: number) {
    const tau = v.midi >= 90 ? 0.4 : v.midi < 45 ? 0.12 : 0.08 // 최고음부는 댐퍼가 없다
    v.gain.gain.setTargetAtTime(0, at, tau)
    v.src.stop(at + tau * 7)
  }

  private kill(v: Voice, tau: number) {
    const t = this.ctx.currentTime
    this.voices.delete(v)
    if (v.startAt > t) { v.gain.gain.cancelScheduledValues(0); v.gain.gain.value = 0; v.src.stop(0); return }
    v.gain.gain.cancelScheduledValues(t)
    v.gain.gain.setTargetAtTime(0, t, tau)
    v.src.stop(t + tau * 7)
  }

  schedule(midi: number, vel: number, when: number, dur: number) {
    if (midi < 12 || midi > 120) return
    const t = Math.max(when, this.ctx.currentTime)
    this.release(this.start(midi, vel, t, true), t + Math.max(0.05, dur))
  }

  click(when: number, down: boolean) {
    const s = this.ctx.createBufferSource()
    s.buffer = this.clicks[down ? 1 : 0]
    s.connect(this.clickGain)
    s.start(when)
  }

  stopScheduled() {
    for (const v of [...this.voices]) if (v.scheduled) this.kill(v, 0.04)
  }

  noteOn(midi: number, vel: number) {
    const old = this.held.get(midi)
    if (old) this.release(old, this.ctx.currentTime)
    this.sustained.delete(midi)
    this.held.set(midi, this.start(midi, vel, this.ctx.currentTime, false))
  }

  noteOff(midi: number) {
    const v = this.held.get(midi)
    if (!v) return
    if (this.pedal) { this.sustained.add(midi); return }
    this.held.delete(midi)
    this.release(v, this.ctx.currentTime)
  }

  setPedal(down: boolean) {
    this.pedal = down
    if (down) return
    for (const m of this.sustained) { this.sustained.delete(m); this.noteOff(m) }
  }

  allOff() {
    this.pedal = false
    this.sustained.clear()
    this.held.clear()
    for (const v of [...this.voices]) this.kill(v, 0.04)
  }
}

let engine: PianoEngine | null = null
export const getEngine = () => (engine ??= new PianoEngine())
