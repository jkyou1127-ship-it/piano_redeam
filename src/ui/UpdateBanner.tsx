import { useEffect } from 'react'
import { setSettings, useSettings } from '../storage/settings'
import { checkUpdate, installUpdate, loadVersion, updatable, useUpdate } from '../update'
import { Toggle } from './controls'

export function UpdateBanner() {
  const u = useUpdate()
  if (u.phase !== 'ready' && u.phase !== 'downloading') return null
  return (
    <section className="update" role="status">
      {u.phase === 'ready'
        ? <><span>새 버전이 준비되었습니다 ({u.next})</span><button className="btn primary" onClick={() => void installUpdate()}>설치</button></>
        : <span>새 버전 내려받는 중… {Math.round(u.progress * 100)}%</span>}
    </section>
  )
}

export function UpdatePanel() {
  const u = useUpdate()
  const { autoUpdate } = useSettings()
  useEffect(() => { void loadVersion() }, [])
  if (!updatable) return null
  const busy = u.phase === 'checking' || u.phase === 'downloading'
  return (
    <>
      <Toggle label="자동 업데이트" hint="앱을 켤 때 새 버전을 확인해 미리 내려받습니다" value={autoUpdate} onChange={v => setSettings({ autoUpdate: v })} />
      <div className="row"><span>현재 버전 {u.current}<small>{
        u.phase === 'checking' ? '확인하는 중…' : u.phase === 'downloading' ? `내려받는 중… ${Math.round(u.progress * 100)}%`
          : u.phase === 'ready' ? `새 버전 준비됨: ${u.next}` : u.phase === 'latest' ? '최신 버전입니다' : u.phase === 'error' ? u.error : ''}</small></span>
        <button className="btn" disabled={busy} onClick={() => void (u.phase === 'ready' ? installUpdate() : checkUpdate(true))}>{u.phase === 'ready' ? '설치' : '업데이트 확인'}</button>
      </div>
    </>
  )
}
