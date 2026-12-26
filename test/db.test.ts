import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { DEMOS } from '../src/midi/demo'
import { deleteSong, importSong, listSongs, loadSong, updateMeta } from '../src/storage/db'

it('저장 → 목록 → 다시 열기 → 기록 갱신 → 중복 → 삭제', async () => {
  const bytes = DEMOS[0].make()
  const { meta } = await importSong(bytes, DEMOS[0].fileName)
  expect((await importSong(bytes, '다른이름.mid')).existed).toBe(true)
  await updateMeta(meta.id, { best: { score: 5, accuracy: 1, maxCombo: 1, rank: 'D', full: false } })
  const [saved] = await listSongs()
  expect(saved.best?.score).toBe(5)
  expect((await loadSong(saved)).notes).toHaveLength(94)
  await expect(importSong(new Uint8Array([1, 2, 3]), 'x.mid')).rejects.toThrow(/MIDI/)
  await deleteSong(meta.id)
  expect(await listSongs()).toEqual([])
})
