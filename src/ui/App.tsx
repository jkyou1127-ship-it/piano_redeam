import { useEffect, useState } from 'react'
import { getEngine } from '../audio/engine'
import type { Mode } from '../game/session'
import { startMidi } from '../input/midiInput'
import type { Role, Song } from '../midi/types'
import type { SongMeta } from '../storage/db'
import { getSettings } from '../storage/settings'
import { Library } from './Library'
import { PlayScreen } from './PlayScreen'
import { SongSetup } from './SongSetup'

export interface PlayRequest { mode: Mode; roles: Role[]; rate: number }
type Screen =
  | { at: 'library' }
  | { at: 'setup'; meta: SongMeta; song: Song }
  | { at: 'play'; meta: SongMeta; song: Song; base: Song; req: PlayRequest }

export function App() {
  const [screen, setScreen] = useState<Screen>({ at: 'library' })
  const [audio, setAudio] = useState(0)

  useEffect(() => {
    const e = getEngine()
    e.setVolume(getSettings().volume)
    if (!e.loaded) void e.load(setAudio).then(() => setAudio(1))
    else setAudio(1)
    void startMidi()
    void navigator.storage?.persist?.().catch(() => {}) // 저장 공간이 부족해도 곡이 지워지지 않도록 요청
  }, [])

  if (screen.at === 'library') return <Library onOpen={(meta, song) => setScreen({ at: 'setup', meta, song })} />
  if (screen.at === 'setup') return (
    <SongSetup meta={screen.meta} base={screen.song} onBack={() => setScreen({ at: 'library' })}
      onStart={(req, song, meta) => { void getEngine().resume(); setScreen({ at: 'play', meta, song, base: screen.song, req }) }} />
  )
  return <PlayScreen key={screen.req.mode} meta={screen.meta} song={screen.song} req={screen.req} audioProgress={audio}
    onExit={meta => setScreen({ at: 'setup', meta, song: screen.base })} />
}
