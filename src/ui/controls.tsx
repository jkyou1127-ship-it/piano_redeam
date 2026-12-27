import type { ReactNode } from 'react'
import { useBack } from './platform'

const ICONS = {
  back: 'M15 5l-7 7 7 7', play: 'M8 5v14l11-7z', pause: 'M8 5v14M16 5v14', restart: 'M5 5v5h5M5.5 10a7 7 0 1 1-.6 4',
  gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6', close: 'M6 6l12 12M18 6L6 18', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  sound: 'M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11', mute: 'M4 9v6h4l5 4V5L8 9zM17 9.5l5 5M22 9.5l-5 5',
  rec: 'M12 5a7 7 0 1 0 .01 0zM12 9.5a2.5 2.5 0 1 0 .01 0z',
  plus: 'M12 5v14M5 12h14', metro: 'M9 4h6l4 16H5zM12 15l5-9', midi: 'M4 6h16v12H4zM9 6v7M15 6v7M9 18v-5M15 18v-5',
}
export type IconName = keyof typeof ICONS
export const Icon = ({ name }: { name: IconName }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill={name === 'play' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={ICONS[name]} />
  </svg>
)

export function IconButton({ icon, label, onClick, active }: { icon: IconName; label: string; onClick: () => void; active?: boolean }) {
  return <button className={`icon-btn${active ? ' on' : ''}`} aria-label={label} title={label} aria-pressed={active} onClick={onClick}><Icon name={icon} /></button>
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  )
}

export function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className="row toggle" role="switch" aria-checked={value} onClick={() => onChange(!value)}>
      <span>{label}{hint && <small>{hint}</small>}</span>
      <i className={value ? 'on' : ''} />
    </button>
  )
}

export function Slider({ label, hint, value, min, max, step, format, onChange }: {
  label: string; hint?: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void
}) {
  const set = (v: number) => onChange(Math.min(max, Math.max(min, Number((Math.round(v / step) * step).toFixed(4)))))
  return (
    <div className="slider">
      <div className="slider-head"><span>{label}</span><b>{format(value)}</b></div>
      <div className="slider-body">
        <button aria-label={`${label} 줄이기`} onClick={() => set(value - step)}>−</button>
        <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={e => set(Number(e.target.value))} />
        <button aria-label={`${label} 늘리기`} onClick={() => set(value + step)}>+</button>
      </div>
      {hint && <small>{hint}</small>}
    </div>
  )
}

export function Sheet({ title, onClose, children, side }: { title: string; onClose: () => void; children: ReactNode; side?: boolean }) {
  useBack(onClose)
  return (
    <div className={`backdrop${side ? ' side' : ''}`} onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <section className="sheet" role="dialog" aria-label={title}>
        <header><h2>{title}</h2><IconButton icon="close" label="닫기" onClick={onClose} /></header>
        <div className="sheet-body">{children}</div>
      </section>
    </div>
  )
}

export const fmtTime = (s: number) => {
  const v = Math.max(0, Math.floor(s))
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`
}
