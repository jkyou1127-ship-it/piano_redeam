import { trackColors } from '../game/renderer'
import { themeOf } from '../game/themes'
import { useSettings } from '../storage/settings'
import type { Role, Song } from '../midi/types'
import { Seg } from './controls'

const FAMILY = ['피아노', '건반 타악기', '오르간', '기타', '베이스', '현악', '앙상블', '금관', '리드', '관악', '신스 리드', '신스 패드', '효과', '민속', '타악', '효과음']
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const noteName = (m: number) => `${NOTE[m % 12]}${Math.floor(m / 12) - 1}`

/** 처음 여는 곡의 기본 역할 */
export function defaultRoles(song: Song): Role[] {
  const melodic = song.tracks.filter(t => !t.drum)
  if (melodic.length <= 2) return song.tracks.map(t => t.drum ? 'off' : 'play')
  const wanted = song.tracks.map(t => !t.drum && (t.hand !== null || t.program < 8))
  if (!wanted.some(Boolean)) {
    const most = Math.max(...melodic.map(t => t.noteCount))
    wanted[song.tracks.findIndex(t => !t.drum && t.noteCount === most)] = true
  }
  return song.tracks.map((t, i) => t.drum ? 'off' : wanted[i] ? 'play' : 'auto')
}

export function TrackList({ song, roles, onChange }: { song: Song; roles: Role[]; onChange: (r: Role[]) => void }) {
  const colors = trackColors(song, themeOf(useSettings().theme))
  return (
    <div className="tracks">
      {song.tracks.map((t, i) => (
        <div className={`track${roles[i] === 'off' ? ' dim' : ''}`} key={i}>
          <i style={{ background: colors[i], boxShadow: `0 0 10px ${colors[i]}` }} />
          <span>
            {t.hand === 'R' ? '오른손' : t.hand === 'L' ? '왼손' : t.drum ? '드럼' : t.name || FAMILY[t.program >> 3]}
            <small>{t.hand && t.name ? `${t.name} · ` : ''}{noteName(t.low)}–{noteName(t.high)} · {t.noteCount.toLocaleString()}음</small>
          </span>
          <Seg label={`트랙 ${i + 1} 역할`} value={roles[i]} options={[['play', '연주'], ['auto', '반주'], ['off', '끔']]}
            onChange={v => onChange(roles.map((r, j) => j === i ? v : r))} />
        </div>
      ))}
    </div>
  )
}
