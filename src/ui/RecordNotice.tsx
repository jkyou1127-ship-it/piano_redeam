import { useEffect } from 'react'
import { canOpenVideo, dismissRecord, openVideo, useRecord } from '../record/recorder'
import { IconButton } from './controls'

/** 녹화 저장 결과. 연주 화면을 나가도 보이도록 앱 맨 위에 둔다 */
export function RecordNotice() {
  const r = useRecord()
  useEffect(() => {
    if (r.phase !== 'saved') return
    const t = setTimeout(dismissRecord, 12000)
    return () => clearTimeout(t)
  }, [r.phase, r.name])
  if (r.phase === 'idle' || r.phase === 'recording') return null
  return (
    <div className="notice" role="status">
      <span>{r.phase === 'saving' ? '녹화를 저장하는 중…' : r.phase === 'saved' ? <>녹화를 저장했습니다<small>{canOpenVideo ? '갤러리 › NeonPiano' : r.name}</small></> : r.error}</span>
      {r.phase === 'saved' && canOpenVideo && <>
        <button className="btn" onClick={() => void openVideo('view')}>보기</button>
        <button className="btn" onClick={() => void openVideo('share')}>공유</button>
      </>}
      {r.phase !== 'saving' && <IconButton icon="close" label="알림 닫기" onClick={dismissRecord} />}
    </div>
  )
}
