import { Capacitor, registerPlugin } from '@capacitor/core'
import { useSyncExternalStore } from 'react'
import type { PianoEngine } from '../audio/engine'
import { themeOf } from '../game/themes'
import { getSettings } from '../storage/settings'
import { dataUrlBody, pickFormat, videoName, videoSize } from './format'

interface VideoSaverPlugin {
  begin(o: { name: string; mime: string }): Promise<void>
  write(o: { data: string }): Promise<void>
  end(): Promise<void>
  abort(): Promise<void>
  view(): Promise<void>
  share(): Promise<void>
}
const native = registerPlugin<VideoSaverPlugin>('VideoSaver')
const isNative = Capacitor.isNativePlatform()

export interface RecordState { phase: 'idle' | 'recording' | 'saving' | 'saved' | 'error'; name: string; error: string }
let state: RecordState = { phase: 'idle', name: '', error: '' }
const subs = new Set<() => void>()
const set = (p: Partial<RecordState>) => { state = { ...state, ...p }; subs.forEach(f => f()) }
export const useRecord = () => useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb) }, () => state)
export const dismissRecord = () => { if (state.phase === 'saved' || state.phase === 'error') set({ phase: 'idle' }) }

const message = (e: unknown) => e instanceof Error ? e.message : String(e)
const FPS = 30

const base64 = (b: Blob) => new Promise<string>((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok(dataUrlBody(r.result as string))
  r.onerror = () => no(r.error)
  r.readAsDataURL(b)
})

/** 연주 화면 캔버스와 피아노 소리를 동영상으로 저장한다. 조각이 나오는 대로 파일에 써서 긴 곡도 메모리에 쌓이지 않는다. */
export class Recorder {
  private canvas = document.createElement('canvas')
  private g: CanvasRenderingContext2D
  private media: MediaRecorder
  private stream: MediaStream
  private writes: Promise<void> = Promise.resolve()
  private parts: Blob[] = []
  private lastFrame = 0
  private stopping: Promise<void> | null = null
  private since = 0
  private total = 0
  private failed: unknown = null

  /** 저장 권한을 얻고 파일을 만든 뒤 녹화기를 돌려준다. 실패하면 상태에 이유를 남기고 null */
  static async create(source: HTMLCanvasElement, engine: PianoEngine, title: string, delay: number): Promise<Recorder | null> {
    if (state.phase === 'recording' || state.phase === 'saving') return null
    try {
      const format = typeof MediaRecorder === 'undefined' ? null : pickFormat(m => MediaRecorder.isTypeSupported(m))
      if (!format) throw new Error('이 기기는 화면 녹화를 지원하지 않습니다. Android System WebView를 업데이트해 주세요.')
      const name = videoName(title, new Date(), format.ext)
      if (isNative) await native.begin({ name, mime: format.mime.split(';')[0] })
      try { const r = new Recorder(source, engine, format.mime, name, delay); set({ phase: 'recording', name, error: '' }); return r }
      catch (e) { if (isNative) await native.abort().catch(() => {}); throw e }
    } catch (e) {
      set({ phase: 'error', error: `녹화를 시작하지 못했습니다: ${message(e)}` })
      return null
    }
  }

  private constructor(private source: HTMLCanvasElement, private engine: PianoEngine, mime: string, private name: string, delay: number) {
    [this.canvas.width, this.canvas.height] = videoSize(source.width, source.height)
    this.g = this.canvas.getContext('2d', { alpha: false })!
    this.stream = this.canvas.captureStream(FPS)
    for (const t of engine.startCapture(delay).getAudioTracks()) this.stream.addTrack(t)
    this.media = new MediaRecorder(this.stream, { mimeType: mime, videoBitsPerSecond: 5_000_000, audioBitsPerSecond: 160_000 })
    this.media.ondataavailable = e => { if (e.data.size) this.save(e.data) }
    this.media.onerror = () => { this.failed ??= new Error('영상 인코더 오류'); void this.stop() }
    this.draw()
    this.media.start(1000)
    this.media.pause()
  }

  private save(b: Blob) {
    if (!isNative) { this.parts.push(b); return }
    this.writes = this.writes.then(async () => { if (!this.failed) await native.write({ data: await base64(b) }) })
      .catch(e => { this.failed ??= e; void this.stop() })
  }

  get active() { return this.stopping === null }
  /** 실제로 녹화된 시간(초) */
  get seconds() { return (this.total + (this.since ? performance.now() - this.since : 0)) / 1000 }

  /** 연주가 멈춘 동안은 녹화도 멈춘다 */
  run(on: boolean) {
    if (!this.active) return
    if (on && this.media.state === 'paused') { this.media.resume(); this.since = performance.now() }
    else if (!on && this.media.state === 'recording') { this.media.pause(); this.total += performance.now() - this.since; this.since = 0 }
  }

  /** 화면을 그린 직후마다 부른다 */
  frame(card?: string[]) {
    const now = performance.now()
    if (!this.active || now - this.lastFrame < 1000 / FPS - 6) return
    this.lastFrame = now
    this.draw(card)
  }

  private draw(card?: string[]) {
    const { g, canvas: c, source: s } = this
    const k = Math.min(c.width / s.width, c.height / s.height)
    const w = s.width * k, h = s.height * k
    if (w < c.width - 16 || h < c.height - 16) { g.fillStyle = '#05060f'; g.fillRect(0, 0, c.width, c.height) } // 도중에 화면을 돌린 경우
    g.drawImage(s, (c.width - w) / 2, (c.height - h) / 2, w, h)
    if (!card) return
    g.fillStyle = '#05060fd9'
    g.fillRect(0, 0, c.width, c.height)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const u = Math.min(c.width, c.height) / 12
    card.forEach((t, i) => {
      g.fillStyle = i === 1 ? themeOf(getSettings().theme).right : '#e9ecff'
      g.font = `${i === 1 ? 800 : 600} ${i === 1 ? u * 1.7 : u * 0.8}px system-ui, sans-serif`
      g.fillText(t, c.width / 2, c.height / 2 + (i - (card.length - 1) / 2) * u * 1.9, c.width * 0.92)
    })
  }

  stop(): Promise<void> {
    return this.stopping ??= (async () => {
      set({ phase: 'saving' })
      try {
        if (this.media.state !== 'inactive') {
          const ended = new Promise<void>(ok => { this.media.onstop = () => ok() })
          this.media.stop()
          await ended
        }
        await this.writes
        if (this.failed) throw this.failed
        if (isNative) await native.end()
        else {
          const a = document.createElement('a')
          a.href = URL.createObjectURL(new Blob(this.parts, { type: this.media.mimeType }))
          a.download = this.name
          a.click()
          setTimeout(() => URL.revokeObjectURL(a.href), 60000)
        }
        set({ phase: 'saved' })
      } catch (e) {
        if (isNative) await native.abort().catch(() => {})
        set({ phase: 'error', error: `녹화를 저장하지 못했습니다: ${message(e)}` })
      } finally {
        this.stream.getTracks().forEach(t => t.stop())
        this.engine.stopCapture()
        this.parts = []
      }
    })()
  }
}

export const canOpenVideo = isNative
export async function openVideo(how: 'view' | 'share') {
  try { await native[how]() } catch (e) { set({ phase: 'error', error: message(e) }) }
}
