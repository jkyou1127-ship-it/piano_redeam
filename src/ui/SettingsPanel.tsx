import { bleAvailable, connectBle, scanBle, useMidiStatus } from '../input/midiInput'
import { setSettings, useSettings } from '../storage/settings'
import { THEMES } from '../game/themes'
import { Seg, Slider, Toggle } from './controls'

export function SettingsPanel() {
  const s = useSettings()
  return (
    <>
      <div className="field"><span>테마</span>
        <div className="themes" role="radiogroup" aria-label="테마">
          {THEMES.map(t => (
            <button key={t.id} role="radio" aria-checked={t.id === s.theme} className={t.id === s.theme ? 'on' : ''} onClick={() => setSettings({ theme: t.id })}>
              <i style={{ background: `linear-gradient(${t.sky[0]}, ${t.sky[1]})` }}><b style={{ background: t.left, boxShadow: `0 0 10px ${t.left}` }} /><b style={{ background: t.right, boxShadow: `0 0 10px ${t.right}` }} /></i>
              {t.name}
            </button>
          ))}
        </div>
      </div>
      <div className="field"><span>모션 효과<small>불꽃 줄기, 타오르는 배경, 화음에 반응하는 원. 느리거나 어지러우면 낮추세요</small></span>
        <Seg label="모션 효과" value={s.motion} onChange={motion => setSettings({ motion })} options={[['off', '끔'], ['normal', '보통'], ['full', '화려하게']]} />
      </div>
      <Slider label="낙하 속도 (하이 스피드)" value={s.hiSpeed} min={0.5} max={6} step={0.25} format={v => `×${v.toFixed(2)}`} onChange={hiSpeed => setSettings({ hiSpeed })} />
      <Slider label="오디오 싱크" value={s.offsetMs} min={-200} max={200} step={5} format={v => `${v > 0 ? '+' : ''}${v}ms`}
        hint="소리가 노트보다 늦게 들리면 +, 빨리 들리면 − 쪽으로 옮기세요. 블루투스 이어폰은 보통 +100~200ms입니다." onChange={offsetMs => setSettings({ offsetMs })} />
      <div className="field"><span>건반 범위</span>
        <Seg label="건반 범위" value={s.range} onChange={range => setSettings({ range })}
          options={[['mine', '내 파트'], ['song', '곡 전체'], ['follow', '자동 추적'], ['full', '88건반']]} />
      </div>
      <Slider label="피아노 음량" value={s.volume} min={0} max={1} step={0.05} format={v => `${Math.round(v * 100)}%`} onChange={volume => setSettings({ volume })} />
      <div className="field"><span>기기 피아노 소리<small>자동: 피아노가 연결되면 끄고, 없으면 켭니다. 감상 모드에서는 항상 납니다</small></span>
        <Seg label="기기 피아노 소리" value={s.appSound} onChange={appSound => setSettings({ appSound })}
          options={[['auto', '자동'], ['on', '항상 켬'], ['off', '항상 끔']]} />
      </div>
      <Toggle label="메트로놈" value={s.metronome} onChange={metronome => setSettings({ metronome })} />
      <Toggle label="터치 보정" hint="손가락 바로 옆의 정답 건반으로 맞춰 줍니다 (터치 전용)" value={s.touchAssist} onChange={touchAssist => setSettings({ touchAssist })} />
      <Toggle label="오타 시 콤보 끊기" value={s.strayBreaksCombo} onChange={strayBreaksCombo => setSettings({ strayBreaksCombo })} />
      <Toggle label="건반 이름 표시" value={s.labels} onChange={labels => setSettings({ labels })} />
      <Toggle label="연주 화면 가로 고정" value={s.orientation === 'landscape'} onChange={v => setSettings({ orientation: v ? 'landscape' : 'auto' })} />
    </>
  )
}

export function MidiPanel() {
  const m = useMidiStatus()
  return (
    <>
      <h3>연결된 건반</h3>
      {m.devices.length === 0 && <p className="muted">없음. USB(OTG) 케이블로 꽂으면 자동으로 연결됩니다.</p>}
      {m.devices.map((d, i) => <div className="row" key={i}><span>{d.name}</span><em>{d.type === 'bluetooth' ? '블루투스' : 'USB'}</em></div>)}
      {bleAvailable && <>
        <h3>블루투스 MIDI</h3>
        <p className="muted">건반을 블루투스 연결 대기 상태로 만든 뒤 검색하세요.</p>
        <button className="btn" disabled={m.scanning} onClick={() => void scanBle()}>{m.scanning ? '검색 중…' : '블루투스 건반 검색'}</button>
        {m.ble.map(d => <button className="row" key={d.address} onClick={() => void connectBle(d)}><span>{d.name}</span><em>연결</em></button>)}
      </>}
      {m.error && <p className="error">{m.error}</p>}
    </>
  )
}
