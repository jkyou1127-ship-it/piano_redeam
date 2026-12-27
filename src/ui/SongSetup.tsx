import { useMemo, useState } from 'react'
import type { Mode } from '../game/session'
import { canSplitHands, splitHands } from '../midi/parse'
import type { Role, Song } from '../midi/types'
import { updateMeta, type SongMeta } from '../storage/db'
import type { PlayRequest } from './App'
import { fmtTime, IconButton, Slider, Toggle } from './controls'
import { useBack } from './platform'
import { defaultRoles, TrackList } from './TrackList'

const MODES: [Mode, string, string][] = [
  ['listen', '감상', '자동으로 연주합니다'],
  ['practice', '연습', '맞는 건반을 누를 때까지 기다립니다'],
  ['rhythm', '리듬게임', '타이밍을 판정하고 점수를 매깁니다'],
]

export function SongSetup({ meta, base, onBack, onStart }: {
  meta: SongMeta; base: Song; onBack: () => void; onStart: (r: PlayRequest, song: Song, meta: SongMeta) => void
}) {
  useBack(onBack)
  const saved = meta.config
  const [split, setSplit] = useState(saved?.split ?? canSplitHands(base))
  const song = useMemo(() => split ? splitHands(base) : base, [base, split])
  const [roles, setRoles] = useState<Role[]>(() => saved && saved.roles.length === song.tracks.length ? saved.roles : defaultRoles(song))
  const [rate, setRate] = useState(saved?.rate ?? 1)
  const [record, setRecord] = useState(false)
  const nothingToPlay = !roles.includes('play')

  function start(mode: Mode) {
    const patch = { playedAt: Date.now(), config: { roles, split, rate } }
    void updateMeta(meta.id, patch).catch(() => {})
    onStart({ mode, roles, rate, record }, song, { ...meta, ...patch })
  }

  return (
    <main className="page setup">
      <header className="top">
        <IconButton icon="back" label="뒤로" onClick={onBack} />
        <h2 className="title">{meta.title}</h2>
      </header>
      <p className="muted info">{fmtTime(song.duration)} · {meta.bpm} BPM{song.tempos.length > 1 ? ` (템포 변화 ${song.tempos.length - 1}회)` : ''} · {song.notes.length.toLocaleString()}음 · Format {song.format}</p>
      <div className="modes">
        {MODES.map(([m, name, desc]) => (
          <button key={m} className={`mode ${m}`} disabled={(m !== 'listen' && nothingToPlay) || roles.every(r => r === 'off')} onClick={() => start(m)}>
            <strong>{name}</strong><span>{desc}</span>
          </button>
        ))}
      </div>
      {nothingToPlay && <p className="warn">‘연주’로 지정된 트랙이 없어 감상 모드만 할 수 있습니다.</p>}
      <section className="card">
        <h3>트랙</h3>
        {canSplitHands(base) && <Toggle label="양손 나누기" hint="한 트랙으로 된 곡을 가온 다(C4) 기준으로 나눕니다" value={split}
          onChange={v => { setSplit(v); setRoles(defaultRoles(v ? splitHands(base) : base)) }} />}
        <TrackList song={song} roles={roles} onChange={setRoles} />
      </section>
      <section className="card">
        <Slider label="재생 속도" value={rate} min={0.25} max={1.5} step={0.05} format={v => `${v.toFixed(2)}x`} onChange={setRate} />
        <Toggle label="녹화하며 시작" hint="연주 화면과 피아노 소리를 영상으로 갤러리에 저장합니다. 연주 중 녹화 버튼으로도 할 수 있습니다" value={record} onChange={setRecord} />
      </section>
    </main>
  )
}
