import { useEffect, useLayoutEffect, useState } from 'react'
import { getEngine } from '../audio/engine'
import type { Mode } from '../game/session'
import { startMidi } from '../input/midiInput'
import type { Role, Song } from '../midi/types'
import type { SongMeta } from '../storage/db'
import { applyTheme } from '../game/themes'
import { getSettings, useSettings } from '../storage/settings'
import { checkUpdate } from '../update'
import { Library } from './Library'
import { PlayScreen } from './PlayScreen'
import { RecordNotice } from './RecordNotice'
import { SongSetup } from './SongSetup'

export interface PlayRequest { mode: Mode; roles: Role[]; rate: number; record: boolean }
type Screen =
  | { at: 'library' }
  | { at: 'setup'; meta: SongMeta; song: Song }
  | { at: 'play'; meta: SongMeta; song: Song; base: Song; req: PlayRequest }

export function App() {
  const { theme } = useSettings()
  useLayoutEffect(() => applyTheme(theme), [theme])
  const [screen, setScreen] = useState<Screen>({ at: 'library' })
  const [audio, setAudio] = useState(0)

  useEffect(() => {
    const e = getEngine()
    e.setVolume(getSettings().volume)
    if (!e.loaded) void e.load(setAudio).then(() => setAudio(1))
    else setAudio(1)
    void startMidi()
    void checkUpdate()
    let last = Date.now()
    // 앱을 켜 둔 채 며칠이 지나도 새 버전을 알 수 있게 다시 열 때 확인한다
    const again = () => { if (!document.hidden && Date.now() - last > 6 * 3600e3) { last = Date.now(); void checkUpdate() } }
    document.addEventListener('visibilitychange', again)
    void navigator.storage?.persist?.().catch(() => {}) // 저장 공간이 부족해도 곡이 지워지지 않도록 요청
    return () => document.removeEventListener('visibilitychange', again)
  }, [])

  return <>{view()}<RecordNotice /></>

  function view() {
  if (screen.at === 'library') return <Library onOpen={(meta, song) => setScreen({ at: 'setup', meta, song })} />
  if (screen.at === 'setup') return (
    <SongSetup meta={screen.meta} base={screen.song} onBack={() => setScreen({ at: 'library' })}
      onStart={(req, song, meta) => { void getEngine().resume(); setScreen({ at: 'play', meta, song, base: screen.song, req }) }} />
  )
  const { base } = screen
  return <PlayScreen key={screen.req.mode} meta={screen.meta} song={screen.song} req={screen.req} audioProgress={audio}
    onExit={meta => setScreen({ at: 'setup', meta, song: base })} />
  }
}
