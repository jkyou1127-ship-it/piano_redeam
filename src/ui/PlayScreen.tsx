import { useEffect, useMemo, useReducer, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { appSoundOn, hasPiano } from '../audio/appSound'
import { getEngine } from '../audio/engine'
import { rank, type Stats } from '../game/judge'
import { Renderer } from '../game/renderer'
import { GameSession, MIN_LOOP } from '../game/session'
import { onMidi, useMidiStatus } from '../input/midiInput'
import { Recorder, useRecord } from '../record/recorder'
import type { Role, Song } from '../midi/types'
import { updateMeta, type SongMeta } from '../storage/db'
import { getSettings, setSettings, useSettings } from '../storage/settings'
import type { PlayRequest } from './App'
import { fmtTime, Icon, IconButton, Sheet, Slider } from './controls'
import { keepAwake, lockLandscape, useBack } from './platform'
import { SettingsPanel } from './SettingsPanel'
import { TrackList } from './TrackList'

const MODE_NAME = { listen: '감상', practice: '연습', rhythm: '리듬게임' }

export function PlayScreen({ meta, song, req, audioProgress, onExit }: {
  meta: SongMeta; song: Song; req: PlayRequest; audioProgress: number; onExit: (m: SongMeta) => void
}) {
  const settings = useSettings()
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const [drawer, setDrawer] = useState(false)
  const [marking, setMarking] = useState<number | null>(null)
  const [toast, setToast] = useState('')
  const [currentMeta, setMeta] = useState(meta)
  const canvas = useRef<HTMLCanvasElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const clock = useRef<HTMLSpanElement>(null)
  const engine = getEngine()

  const session = useMemo(() => {
    const s = getSettings()
    return new GameSession(song, {
      mode: req.mode, roles: req.roles, rate: req.rate, loop: null,
      offset: s.offsetMs / 1000, metronome: s.metronome, strayBreaksCombo: s.strayBreaksCombo,
    }, engine, engine)
  }, [song, req, engine])
  const fullTotal = useRef(session.stats.total)
  const lastLoop = useRef(0)

  // 설정 즉시 반영
  session.opt.offset = settings.offsetMs / 1000
  session.opt.metronome = settings.metronome

  // 피아노가 연결되면 기기 소리를 끈다. 스피커 버튼으로 바꾼 값은 피아노를 뽑거나 꽂기 전까지 유지
  const piano = hasPiano(useMidiStatus().devices)
  const [manual, setManual] = useState<boolean | null>(null)
  const sound = manual ?? appSoundOn(settings.appSound, piano, req.mode === 'listen')
  useEffect(() => {
    engine.setVolume(sound ? settings.volume : 0)
    return () => engine.setVolume(settings.volume)
  }, [engine, sound, settings.volume])
  const before = useRef<boolean | null>(null)
  useEffect(() => {
    const first = before.current === null
    before.current = piano
    setManual(null)
    if (first && !piano) return
    const on = appSoundOn(settings.appSound, piano, req.mode === 'listen')
    say(`${piano ? '피아노 연결됨' : '피아노 연결 끊김'} · 기기 소리 ${on ? '켬' : '끔'}`)
  }, [piano])
  useEffect(() => setManual(null), [settings.appSound])
  useEffect(() => { session.opt.strayBreaksCombo = settings.strayBreaksCombo }, [session, settings.strayBreaksCombo])

  useEffect(() => { lockLandscape(settings.orientation === 'landscape'); return () => lockLandscape(false) }, [settings.orientation])
  useEffect(() => { keepAwake(true); return () => keepAwake(false) }, [])

  const say = (m: string) => { setToast(m); window.setTimeout(() => setToast(t => t === m ? '' : t), 2200) }

  async function play() {
    await engine.resume()
    session.play()
  }
  function pause() { session.pause() }

  // ── 상태 변화 처리
  session.onChange = () => {
    if (session.loopCount > lastLoop.current && session.lastLoopStats) {
      const s = session.lastLoopStats
      say(`${session.loopCount}회차 ${s.accuracy.toFixed(1)}% · 최대 콤보 ${s.maxCombo}`)
    }
    lastLoop.current = session.loopCount
    if (session.state === 'finished') { saveBest(); endCard() }
    else recorder.current?.run(session.state === 'playing')
    rerender()
  }
  // ── 녹화
  const recorder = useRef<Recorder | null>(null)
  const recordPhase = useRecord().phase
  const recording = recordPhase === 'recording'
  const recTime = useRef<HTMLSpanElement>(null)
  const card = useRef<string[] | undefined>(undefined)
  const starting = useRef(false)
  async function startRecording() {
    if (recorder.current?.active || starting.current || !canvas.current) return
    starting.current = true
    card.current = undefined
    const r = await Recorder.create(canvas.current, engine, song.title, session.visualDelay())
    starting.current = false
    if (!r) return
    if (!canvas.current) { void r.stop(); return } // 권한 창이 떠 있는 동안 화면을 나갔다
    recorder.current = r
    r.run(session.state === 'playing')
  }
  const stopRecording = () => { void recorder.current?.stop() }
  /** 곡이 끝나면 결과를 3초 보여 주고 저장한다 */
  function endCard() {
    const r = recorder.current
    if (!r?.active || card.current) return
    const s = session.stats
    card.current = session.judge
      ? [song.title, `${rank(s)}  ${s.score.toLocaleString()}`, `${s.accuracy.toFixed(2)}% · 최대 콤보 ${s.maxCombo}${s.total > 0 && s.MISS === 0 ? ' · FULL COMBO' : ''}`]
      : [song.title, '연주 끝']
    window.setTimeout(() => void r.stop(), 3000)
  }
  const [saveNote, setSaveNote] = useState('')
  function saveBest() {
    if (!session.judge) return
    const s = session.stats
    if (s.total !== fullTotal.current || session.opt.rate < 1) {
      setSaveNote('처음부터 1.0배속 이상으로 완주해야 최고 기록에 저장됩니다.')
      return
    }
    setSaveNote('')
    if (currentMeta.best && currentMeta.best.score >= s.score) return
    const best = { score: s.score, accuracy: s.accuracy, maxCombo: s.maxCombo, rank: rank(s), full: s.MISS === 0 }
    setMeta({ ...currentMeta, best })
    setSaveNote('최고 기록 갱신!')
    void updateMeta(meta.id, { best }).catch(() => setSaveNote('기록을 저장하지 못했습니다.'))
  }

  // ── 건반 입력 (터치/마우스/MIDI 공용)
  const input = useMemo(() => {
    const pressed = new Map<number, boolean>()
    const counts = new Map<number, number>()
    return {
      pressed,
      down(midi: number, perf: number, vel?: number) {
        const target = session.press(midi, perf)
        counts.set(midi, (counts.get(midi) ?? 0) + 1)
        pressed.set(midi, target !== null || session.state !== 'playing')
        // 터치는 세기를 알 수 없으므로 맞힌 노트의 원래 세기로 소리 낸다
        engine.noteOn(midi, vel ?? target?.vel ?? 0.6)
      },
      up(midi: number) {
        const n = (counts.get(midi) ?? 1) - 1
        if (n > 0) { counts.set(midi, n); return }
        counts.delete(midi)
        pressed.delete(midi)
        engine.noteOff(midi)
      },
      clear() { counts.clear(); pressed.clear() },
    }
  }, [session, engine])

  const renderer = useRef<Renderer | null>(null)
  const pointers = useRef(new Map<number, number>())

  function locate(e: RPointerEvent) {
    const r = canvas.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top] as const
  }
  function onDown(e: RPointerEvent) {
    e.preventDefault()
    void engine.resume()
    const [x, y] = locate(e)
    let key = renderer.current?.keyAt(x, y) ?? null
    if (key === null) return
    if (e.pointerType !== 'mouse' && settings.touchAssist) key = renderer.current!.layout.snap(x, key, session.expected(e.timeStamp))
    if (key === null) return
    pointers.current.set(e.pointerId, key)
    try { canvas.current!.setPointerCapture(e.pointerId) } catch { /* 이미 떼어진 손가락 */ }
    input.down(key, e.timeStamp)
  }
  function onMove(e: RPointerEvent) {
    // 글리산도는 판정이 없는 감상 모드에서만 (게임 중 손가락 흔들림이 오타가 되지 않도록)
    const cur = pointers.current.get(e.pointerId)
    if (cur === undefined || req.mode !== 'listen') return
    const key = renderer.current?.keyAt(...locate(e)) ?? null
    if (key === null || key === cur) return
    input.up(cur)
    pointers.current.set(e.pointerId, key)
    input.down(key, e.timeStamp)
  }
  function onUp(e: RPointerEvent) {
    const cur = pointers.current.get(e.pointerId)
    if (cur === undefined) return
    pointers.current.delete(e.pointerId)
    input.up(cur)
  }

  useEffect(() => onMidi((m, perf) => {
    if (m.type === 'on') { void engine.resume(); input.down(m.midi, perf, m.vel) }
    else if (m.type === 'off') input.up(m.midi)
    else engine.setPedal(m.down)
  }), [input, engine])

  // ── 렌더 루프
  useEffect(() => {
    const el = canvas.current!
    const r = renderer.current = new Renderer(el, song, getSettings().theme)
    r.resize()
    if (import.meta.env.DEV) Object.assign(window, { __neon: { session, renderer: r } }) // 브라우저 자동 테스트용
    const ro = new ResizeObserver(() => r.resize())
    ro.observe(el)
    let raf = 0
    let lastText = ''
    const frame = () => {
      raf = requestAnimationFrame(frame)
      session.tick()
      r.draw(session, input.pressed, getSettings())
      const rec = recorder.current
      if (rec?.active) {
        rec.frame(card.current)
        if (recTime.current) recTime.current.textContent = fmtTime(rec.seconds)
      }
      const pos = Math.max(0, session.position())
      bar.current?.style.setProperty('--p', String(Math.min(1, pos / song.duration)))
      const text = fmtTime(pos)
      if (clock.current && text !== lastText) clock.current.textContent = lastText = text
    }
    raf = requestAnimationFrame(frame)
    // 렌더링이 밀려도 소리 예약은 끊기지 않게 별도 타이머로도 진행한다
    const timer = window.setInterval(() => session.tick(), 25)
    return () => { cancelAnimationFrame(raf); clearInterval(timer); ro.disconnect() }
  }, [session, song, input])

  useEffect(() => {
    const hide = () => { if (document.hidden) { stopRecording(); session.pause(); input.clear(); pointers.current.clear(); engine.allOff(); engine.suspend() } }
    // 전화 등으로 오디오가 끊기면 노트도 멈춘다
    const state = () => { if (engine.ctx.state !== 'running') session.pause() }
    document.addEventListener('visibilitychange', hide)
    engine.ctx.addEventListener('statechange', state)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      engine.ctx.removeEventListener('statechange', state)
      stopRecording()
      session.pause()
      engine.allOff()
    }
  }, [session, engine, input])

  const ready = audioProgress >= 1
  const auto = useRef(false)
  useEffect(() => {
    if (!ready || auto.current) return
    const t = window.setTimeout(() => { auto.current = true; void (async () => { if (req.record) await startRecording(); await play() })() }, 500) // 가로 전환이 끝난 뒤 시작
    return () => clearTimeout(t)
  }, [ready])

  const exit = () => onExit({ ...currentMeta, config: currentMeta.config && { ...currentMeta.config, roles: session.opt.roles, rate: session.opt.rate } })
  useBack(() => { if (session.state === 'playing') pause(); else exit() })

  // ── A-B
  const loop = session.opt.loop
  function markLoop() {
    const pos = Math.max(0, session.position())
    if (loop) { session.setLoop(null); say('구간 반복 해제'); return }
    if (marking === null) { setMarking(pos); say('A 지점 지정. 끝낼 곳에서 B를 누르세요'); return }
    const [a, b] = [Math.min(marking, pos), Math.max(marking, pos)]
    if (b - a < MIN_LOOP) { say('구간이 너무 짧습니다. 조금 더 진행한 뒤 누르세요'); return }
    setMarking(null)
    session.setLoop({ a, b })
  }
  function setRate(rate: number) {
    session.setRate(rate)
    saveConfig(session.opt.roles, rate)
  }
  function setRoles(roles: Role[]) {
    session.setRoles(roles)
    fullTotal.current = roles === req.roles ? fullTotal.current : new GameSession(song, { ...session.opt, loop: null }, engine, { schedule() {}, click() {}, stopScheduled() {} }).stats.total
    saveConfig(roles, session.opt.rate)
  }
  function saveConfig(roles: Role[], rate: number) {
    void updateMeta(meta.id, { config: { roles, rate, split: meta.config?.split ?? false } }).catch(() => {})
  }
  function seekFrom(e: RPointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    session.seek(((e.clientX - r.left) / r.width) * song.duration)
  }

  const playing = session.state === 'playing'
  const pct = (t: number) => `${(t / song.duration) * 100}%`
  return (
    <main className="play">
      <header className="playbar">
        <IconButton icon="back" label="나가기" onClick={exit} />
        <IconButton icon={playing ? 'pause' : 'play'} label={playing ? '일시정지' : '재생'} onClick={() => playing ? pause() : void play()} />
        <IconButton icon="restart" label="처음부터" onClick={() => session.restart()} />
        <div className="progress" ref={bar} role="slider" aria-label="재생 위치" aria-valuemin={0} aria-valuemax={Math.round(song.duration)} aria-valuenow={Math.round(Math.max(0, session.position()))} tabIndex={0} onPointerUp={seekFrom}>
          <i />
          {loop && <b style={{ left: pct(loop.a), width: pct(loop.b - loop.a) }} />}
          {marking !== null && <b style={{ left: pct(marking), width: 2 }} />}
        </div>
        <span className="time"><span ref={clock}>0:00</span>/{fmtTime(song.duration)}</span>
        <button className={`chip${loop || marking !== null ? ' on' : ''}`} onClick={markLoop} aria-label="구간 반복">{loop ? 'A-B ✕' : marking !== null ? 'B 지정' : 'A-B'}</button>
        <button className="chip" onClick={() => setDrawer(true)} aria-label="재생 속도">{session.opt.rate.toFixed(2)}x</button>
        <button className={`icon-btn rec${recording ? ' on' : ''}`} aria-label={recording ? '녹화 끝내고 저장' : '녹화 시작'} aria-pressed={recording} disabled={recordPhase === 'saving'} onClick={() => recording ? stopRecording() : void startRecording()}>
          <Icon name="rec" />{recording && <span ref={recTime}>0:00</span>}
        </button>
        <IconButton icon={sound ? 'sound' : 'mute'} label={sound ? '기기 피아노 소리 끄기' : '기기 피아노 소리 켜기'} active={sound} onClick={() => setManual(!sound)} />
        <IconButton icon="metro" label="메트로놈" active={settings.metronome} onClick={() => setSettings({ metronome: !settings.metronome })} />
        <IconButton icon="gear" label="연주 옵션" onClick={() => { pause(); setDrawer(true) }} />
      </header>
      <div className="stage">
        <canvas ref={canvas} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onContextMenu={e => e.preventDefault()} />
        {!ready && <div className="overlay"><p>피아노 음원 준비 중… {Math.round(audioProgress * 100)}%</p></div>}
        {ready && !playing && session.state !== 'finished' && !drawer && (
          <button className="bigplay" onClick={() => void play()} aria-label="연주 시작"><Icon name="play" /><span>{MODE_NAME[req.mode]}</span></button>
        )}
        {toast && <div className="toast" role="status">{toast}</div>}
        {session.state === 'finished' && <Result session={session} note={saveNote} onRetry={() => void play()} onExit={exit} />}
      </div>
      {drawer && (
        <Sheet title="연주 옵션" side onClose={() => setDrawer(false)}>
          <Slider label="재생 속도" value={session.opt.rate} min={0.25} max={1.5} step={0.05} format={v => `${v.toFixed(2)}x`} onChange={setRate} />
          <SettingsPanel />
          <h3>트랙</h3>
          <TrackList song={song} roles={session.opt.roles} onChange={setRoles} />
        </Sheet>
      )}
    </main>
  )
}

function Result({ session, note, onRetry, onExit }: { session: GameSession; note: string; onRetry: () => void; onExit: () => void }) {
  const s: Stats = session.stats
  const g = session.gate
  const hits = s.judged - s.MISS
  return (
    <div className="overlay result">
      {session.judge ? (
        <>
          <div className="rank">{rank(s)}</div>
          <div>
            <p className="score">{s.score.toLocaleString()}</p>
            <p className="acc">{s.accuracy.toFixed(2)}% · 최대 콤보 {s.maxCombo}{s.total > 0 && s.MISS === 0 ? ' · FULL COMBO' : ''}</p>
            <dl>{(['PERFECT', 'GREAT', 'GOOD', 'MISS'] as const).map(k => <div key={k} className={k}><dt>{k}</dt><dd>{s[k]}</dd></div>)}<div><dt>오타</dt><dd>{s.stray}</dd></div></dl>
            {hits > 0 && <p className="muted">평균 타이밍 {s.errorSum >= 0 ? '느림' : '빠름'} {Math.abs(s.errorSum / hits * 1000).toFixed(0)}ms</p>}
            {note && <p className="muted">{note}</p>}
          </div>
        </>
      ) : <div><p className="score">{g ? '연습 완료' : '연주가 끝났습니다'}</p>{g && g.total > 0 && <p className="acc">한 번에 맞힌 비율 {Math.round(g.clean / g.total * 100)}% · 오답 {g.wrong}회</p>}</div>}
      <div className="actions"><button className="btn" onClick={onExit}>나가기</button><button className="btn primary" onClick={onRetry}>다시 하기</button></div>
    </div>
  )
}
