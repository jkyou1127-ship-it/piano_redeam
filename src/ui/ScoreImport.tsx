import { useEffect, useRef, useState } from 'react'
import { Cancelled, readSheet, type ScoreResult } from '../omr/import'
import { playOrder, scoreToMidi } from '../omr/toMidi'
import { fmtTime, Sheet, Slider, Toggle } from './controls'
import { keepAwake } from './platform'

const text = (e: unknown) => e instanceof Error ? e.message : String(e)

/** 악보 한 파일: 인식 → 확인 → 저장 */
export function ScoreImport({ file, onDone, onClose }: {
  file: { name: string; bytes: Uint8Array }
  onDone: (midi: Uint8Array, name: string) => Promise<void>
  onClose: () => void
}) {
  const [progress, setProgress] = useState<[number, string]>([0, ''])
  const [result, setResult] = useState<ScoreResult | null>(null)
  const [error, setError] = useState('')
  const [bpm, setBpm] = useState(100)
  const [repeats, setRepeats] = useState(false)
  const [saving, setSaving] = useState(false)
  const once = useRef(false)

  useEffect(() => {
    const stop = new AbortController()
    once.current = false
    keepAwake(true)
    readSheet(file.bytes, (f, t) => { if (!stop.signal.aborted) setProgress([f, t]) }, stop.signal)
      .then(r => { if (!stop.signal.aborted) setResult(r) }, e => { if (!(e instanceof Cancelled) && !stop.signal.aborted) setError(text(e)) })
      .finally(() => keepAwake(false))
    return () => stop.abort()
  }, [file])

  async function save() {
    if (!result || once.current) return
    once.current = true
    setSaving(true)
    try { await onDone(scoreToMidi(result.score, bpm, repeats), file.name.replace(/\.[^.]+$/, '') + '.mid') }
    catch (e) { setError(text(e)); once.current = false; setSaving(false) }
  }

  const ms = result?.score.measures ?? []
  const doubt = ms.flatMap((m, i) => m.doubtful ? [i + 1] : [])
  const notes = ms.reduce((a, m) => a + m.notes.length, 0)
  const beats = playOrder(ms, repeats).reduce((a, m) => a + m.len, 0)

  return (
    <Sheet title="악보 불러오기" onClose={onClose}>
      <p className="info">{file.name}</p>
      {error ? (
        <><p className="error" role="alert">{error}</p><div className="actions"><button className="btn" onClick={onClose}>닫기</button></div></>
      ) : !result ? (
        <>
          <div className="meter" role="progressbar" aria-valuenow={Math.round(progress[0] * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${progress[0] * 100}%` }} /></div>
          <p className="muted">{progress[1]} 인터넷 없이 기기 안에서 읽습니다. 쪽수가 많으면 몇 분 걸릴 수 있습니다.</p>
          <div className="actions"><button className="btn" onClick={onClose}>취소</button></div>
        </>
      ) : (
        <>
          <p>{result.pages}쪽 · {ms.length}마디 · {notes.toLocaleString()}음 · {fmtTime(beats * 60 / bpm)}</p>
          {result.skipped.length > 0 && <p className="muted">오선이 없어 건너뛴 쪽: {result.skipped.join(', ')}</p>}
          {doubt.length > 0 && <p className="warn">박자가 딱 맞지 않아 틀렸을 수 있는 마디 {doubt.length}개: {doubt.slice(0, 20).join(', ')}{doubt.length > 20 ? ' …' : ''}</p>}
          <Slider label="빠르기 (4분음표 기준)" value={bpm} min={30} max={240} step={2} format={v => `${v} BPM`} hint="악보의 빠르기 숫자는 읽지 않으니 직접 맞춰 주세요." onChange={setBpm} />
          {ms.some(m => m.repeatEnd) && <Toggle label="도돌이표 펼치기" hint="1번·2번 괄호는 구분하지 못하고 그대로 두 번 연주합니다" value={repeats} onChange={setRepeats} />}
          <div className="actions">
            <button className="btn" onClick={onClose}>취소</button>
            <button className="btn primary" disabled={saving} onClick={() => void save()}>채보 만들기</button>
          </div>
        </>
      )}
    </Sheet>
  )
}
