import { useSyncExternalStore } from 'react'

export type RangeMode = 'mine' | 'song' | 'follow' | 'full'
export interface Settings {
  hiSpeed: number
  offsetMs: number
  metronome: boolean
  range: RangeMode
  volume: number
  keySound: boolean
  touchAssist: boolean
  strayBreaksCombo: boolean
  labels: boolean
  orientation: 'landscape' | 'auto'
}

const KEY = 'neon-piano-settings'
const DEFAULTS: Settings = {
  hiSpeed: 1.5, offsetMs: 0, metronome: false, range: 'mine', volume: 0.8,
  keySound: true, touchAssist: true, strayBreaksCombo: false, labels: true, orientation: 'landscape',
}

let current: Settings = DEFAULTS
try { current = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { /* 손상된 설정은 기본값으로 */ }
const subs = new Set<() => void>()

export const getSettings = () => current
export function setSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch }
  localStorage.setItem(KEY, JSON.stringify(current))
  subs.forEach(f => f())
}
export const useSettings = () => useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb) }, getSettings)
