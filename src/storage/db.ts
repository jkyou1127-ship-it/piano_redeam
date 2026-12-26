import { canSplitHands, parseSong } from '../midi/parse'
import type { Role, Song } from '../midi/types'

export interface SongConfig { roles: Role[]; split: boolean; rate: number }
export interface Best { score: number; accuracy: number; maxCombo: number; rank: string; full: boolean }
export interface SongMeta {
  id: string
  title: string
  fileName: string
  addedAt: number
  playedAt: number
  duration: number
  noteCount: number
  trackCount: number
  bpm: number
  best?: Best
  config?: SongConfig
}

const DB = 'neon-piano'
let opening: Promise<IDBDatabase> | null = null

const wrap = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })

function open(): Promise<IDBDatabase> {
  return opening ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('meta', { keyPath: 'id' })
      r.result.createObjectStore('files') // 원본 바이트를 보관하고 열 때 다시 파싱한다
    }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => { opening = null; no(r.error) }
  })
}

const committed = (tx: IDBTransaction) => new Promise<void>((ok, no) => {
  tx.oncomplete = () => ok()
  tx.onerror = tx.onabort = () => no(tx.error?.name === 'QuotaExceededError'
    ? new Error('기기 저장 공간이 부족해 곡을 저장하지 못했습니다.') : tx.error ?? new Error('저장이 중단되었습니다.'))
})

/** 내용이 같은 파일은 같은 id (FNV-1a 두 벌 + 길이) */
export function contentId(b: Uint8Array): string {
  let h1 = 0x811c9dc5, h2 = 0x1234567
  for (let i = 0; i < b.length; i++) {
    h1 = Math.imul(h1 ^ b[i], 0x01000193)
    h2 = Math.imul(h2 ^ b[i], 0x5bd1e995) + i | 0
  }
  return `${(h1 >>> 0).toString(16)}${(h2 >>> 0).toString(16)}-${b.length}`
}

export async function listSongs(): Promise<SongMeta[]> {
  const all = await wrap<SongMeta[]>((await open()).transaction('meta').objectStore('meta').getAll())
  return all.sort((a, b) => Math.max(b.playedAt, b.addedAt) - Math.max(a.playedAt, a.addedAt))
}

/** 파싱에 성공한 파일만 저장한다. 실패하면 MidiParseError가 그대로 올라간다. */
export async function importSong(bytes: Uint8Array, fileName: string): Promise<{ meta: SongMeta; song: Song; existed: boolean }> {
  const song = parseSong(bytes, fileName)
  const id = contentId(bytes)
  const db = await open()
  const old = await wrap<SongMeta | undefined>(db.transaction('meta').objectStore('meta').get(id))
  if (old) return { meta: old, song, existed: true }
  const meta: SongMeta = {
    id, fileName, title: song.title, addedAt: Date.now(), playedAt: 0, duration: song.duration,
    noteCount: song.notes.length, trackCount: song.tracks.length,
    bpm: Math.round((song.tempos.filter(t => t.time <= song.notes[0].start).pop() ?? song.tempos[0]).bpm),
    config: { roles: [], split: canSplitHands(song), rate: 1 },
  }
  const tx = db.transaction(['meta', 'files'], 'readwrite')
  tx.objectStore('meta').put(meta)
  tx.objectStore('files').put(bytes, id)
  await committed(tx)
  return { meta, song, existed: false }
}

export async function loadSong(meta: SongMeta): Promise<Song> {
  const bytes = await wrap<Uint8Array | undefined>((await open()).transaction('files').objectStore('files').get(meta.id))
  if (!bytes) throw new Error('저장된 MIDI 데이터를 찾을 수 없습니다. 목록에서 삭제하고 다시 불러와 주세요.')
  return parseSong(bytes, meta.fileName)
}

export async function updateMeta(id: string, patch: Partial<SongMeta>): Promise<void> {
  const tx = (await open()).transaction('meta', 'readwrite')
  const s = tx.objectStore('meta')
  const cur = await wrap<SongMeta | undefined>(s.get(id))
  if (cur) s.put({ ...cur, ...patch })
  await committed(tx)
}

export async function deleteSong(id: string): Promise<void> {
  const tx = (await open()).transaction(['meta', 'files'], 'readwrite')
  tx.objectStore('meta').delete(id)
  tx.objectStore('files').delete(id)
  await committed(tx)
}
