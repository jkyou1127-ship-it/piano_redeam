import { useCallback, useEffect, useRef, useState } from 'react'
import { DEMOS } from '../midi/demo'
import type { Song } from '../midi/types'
import { useMidiStatus } from '../input/midiInput'
import { isImage, isPdf } from '../omr/import'
import { deleteSong, importSong, listSongs, loadSong, type SongMeta } from '../storage/db'
import { fmtTime, Icon, IconButton, Sheet } from './controls'
import { ScoreImport } from './ScoreImport'
import { UpdateBanner, UpdatePanel } from './UpdateBanner'
import { MidiPanel, SettingsPanel } from './SettingsPanel'

interface Report { file: string; message: string; ok: boolean }
const text = (e: unknown) => e instanceof Error ? e.message : String(e)

export function Library({ onOpen }: { onOpen: (m: SongMeta, s: Song) => void }) {
  const [songs, setSongs] = useState<SongMeta[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [reports, setReports] = useState<Report[]>([])
  const [panel, setPanel] = useState<'settings' | 'midi' | null>(null)
  const [removing, setRemoving] = useState<SongMeta | null>(null)
  const [query, setQuery] = useState('')
  const [sheets, setSheets] = useState<{ name: string; bytes: Uint8Array }[]>([])
  const pdfInput = useRef<HTMLInputElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const midi = useMidiStatus()

  const refresh = useCallback(async () => {
    try { setSongs(await listSongs()) }
    catch (e) { setSongs([]); setReports([{ file: '곡 목록', message: `저장소를 열지 못했습니다: ${text(e)}`, ok: false }]) }
  }, [])
  useEffect(() => { void refresh() }, [refresh])

  async function importAll(files: { name: string; read: () => Promise<Uint8Array> }[]) {
    setBusy(true)
    const out: Report[] = []
    const scores: typeof sheets = []
    let opened: { meta: SongMeta; song: Song } | null = null
    for (const f of files) {
      try {
        let bytes: Uint8Array
        try { bytes = await f.read() } catch (e) { throw new Error(`파일을 읽지 못했습니다. 접근 권한이 없거나 클라우드에서 내려받지 못한 파일입니다. (${text(e)})`) }
        if (isPdf(bytes) || isImage(bytes)) { scores.push({ name: f.name, bytes }); continue }
        const r = await importSong(bytes, f.name)
        opened = r
        if (r.existed) out.push({ file: f.name, message: `이미 목록에 있습니다 (“${r.meta.title}”).`, ok: true })
        for (const w of r.song.warnings) out.push({ file: f.name, message: w, ok: true })
      } catch (e) { out.push({ file: f.name, message: text(e), ok: false }) }
    }
    setReports(out)
    setSheets(scores)
    setBusy(false)
    await refresh()
    if (files.length === 1 && opened && out.length === 0) onOpen(opened.meta, opened.song)
  }

  async function saveScore(midi: Uint8Array, name: string) {
    const r = await importSong(midi, name)
    setSheets(q => q.slice(1))
    await refresh()
    if (sheets.length === 1) onOpen(r.meta, r.song)
  }

  async function open(m: SongMeta) {
    try { onOpen(m, await loadSong(m)) } catch (e) { setReports([{ file: m.title, message: text(e), ok: false }]) }
  }

  const addDemos = () => importAll(DEMOS.map(d => ({ name: d.fileName, read: async () => d.make() })))
  const shown = songs?.filter(s => s.title.toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <main className="page">
      <header className="top">
        <h1>NEON<b>PIANO</b></h1>
        <IconButton icon="midi" label="MIDI 건반 연결" active={midi.devices.length > 0} onClick={() => setPanel('midi')} />
        <IconButton icon="gear" label="설정" onClick={() => setPanel('settings')} />
      </header>

      <UpdateBanner />

      {/* 안드로이드는 .mid의 MIME이 기기마다 달라 accept로 거르면 선택이 막힌다 → 모두 허용하고 내용으로 검사 */}
      <input ref={input} type="file" multiple hidden data-testid="file" onChange={e => {
        const files = [...(e.target.files ?? [])]
        e.target.value = ''
        if (files.length) void importAll(files.map(f => ({ name: f.name, read: async () => new Uint8Array(await f.arrayBuffer()) })))
      }} />
      <button className="btn primary wide" disabled={busy} onClick={() => input.current?.click()}>
        <Icon name="plus" />{busy ? '불러오는 중…' : 'MIDI 파일 불러오기'}
      </button>
      <input ref={pdfInput} type="file" accept="application/pdf,image/*" multiple hidden data-testid="sheet" onChange={e => {
        const files = [...(e.target.files ?? [])]
        e.target.value = ''
        if (files.length) void importAll(files.map(f => ({ name: f.name, read: async () => new Uint8Array(await f.arrayBuffer()) })))
      }} />
      <button className="btn wide stack" disabled={busy} onClick={() => pdfInput.current?.click()}><Icon name="plus" />악보 PDF 불러오기</button>

      {reports.length > 0 && (
        <section className="reports" role="alert">
          {reports.map((r, i) => <p key={i} className={r.ok ? 'warn' : 'error'}><b>{r.file}</b>{r.message}</p>)}
          <button className="link" onClick={() => setReports([])}>확인</button>
        </section>
      )}

      {songs && songs.length > 6 && <input className="search" type="search" placeholder="곡 검색" aria-label="곡 검색" value={query} onChange={e => setQuery(e.target.value)} />}
      {songs?.length === 0 && (
        <section className="empty">
          <p>아직 곡이 없습니다.<br />기기에 있는 .mid 파일을 불러오거나 데모 곡으로 시작해 보세요.</p>
          <button className="btn" disabled={busy} onClick={() => void addDemos()}>데모 곡 추가</button>
        </section>
      )}
      <ul className="songs">
        {shown?.map(s => (
          <li key={s.id}>
            <button className="song" onClick={() => void open(s)}>
              <strong>{s.title}</strong>
              <span>{fmtTime(s.duration)} · {s.bpm} BPM · {s.noteCount.toLocaleString()}음 · {s.trackCount}트랙</span>
              {s.best && <em><b>{s.best.rank}</b>{s.best.score.toLocaleString()} · {s.best.accuracy.toFixed(1)}%{s.best.full ? ' · FULL COMBO' : ''}</em>}
            </button>
            <IconButton icon="trash" label={`${s.title} 삭제`} onClick={() => setRemoving(s)} />
          </li>
        ))}
      </ul>

      {sheets[0] && <ScoreImport key={sheets.length} file={sheets[0]} onDone={saveScore} onClose={() => setSheets(q => q.slice(1))} />}
      {panel === 'settings' && <Sheet title="설정" onClose={() => setPanel(null)}><SettingsPanel /><UpdatePanel /><p className="muted credit">피아노 음원: Salamander Grand Piano V3 © Alexander Holm (CC BY 3.0), 길이·포맷 편집<br />PDF 표시: PDF.js (Apache 2.0) · 악보 인식 실행: ONNX Runtime (MIT)</p></Sheet>}
      {panel === 'midi' && <Sheet title="MIDI 건반" onClose={() => setPanel(null)}><MidiPanel /></Sheet>}
      {removing && (
        <Sheet title="곡 삭제" onClose={() => setRemoving(null)}>
          <p>“{removing.title}”을(를) 목록에서 지울까요? 기록도 함께 사라집니다. 원본 파일은 그대로 남습니다.</p>
          <div className="actions">
            <button className="btn" onClick={() => setRemoving(null)}>취소</button>
            <button className="btn danger" onClick={() => { const id = removing.id; setRemoving(null); void deleteSong(id).then(refresh) }}>삭제</button>
          </div>
        </Sheet>
      )}
    </main>
  )
}
