import type { Motion } from '../game/effects'
import type { ThemeId } from '../game/themes'
import { useSyncExternalStore } from 'react'

/** 기기에서 나는 피아노 소리: 자동(피아노가 연결되면 끔) / 항상 켬 / 항상 끔 */
export type AppSound = 'auto' | 'on' | 'off'
export type RangeMode = 'mine' | 'song' | 'follow' | 'full'
export interface Settings {
  hiSpeed: number
  offsetMs: number
  metronome: boolean
  range: RangeMode
  volume: number
  appSound: AppSound
  autoUpdate: boolean
  touchAssist: boolean
  strayBreaksCombo: boolean
  labels: boolean
  theme: ThemeId
  motion: Motion
  orientation: 'landscape' | 'auto'
}

const KEY = 'neon-piano-settings'
const DEFAULTS: Settings = {
  hiSpeed: 1.5, offsetMs: 0, metronome: false, range: 'mine', volume: 0.8,
  appSound: 'auto', autoUpdate: true, touchAssist: true, strayBreaksCombo: false, labels: true, theme: 'fire',
  motion: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'normal' : 'full', orientation: 'landscape',
}

let current: Settings = DEFAULTS
try {
  const { keySound: _old, ...saved } = JSON.parse(localStorage.getItem(KEY) ?? '{}')
  current = { ...DEFAULTS, ...saved }
} catch { /* 손상된 설정은 기본값으로 */ }
const subs = new Set<() => void>()

export const getSettings = () => current
export function setSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch }
  localStorage.setItem(KEY, JSON.stringify(current))
  subs.forEach(f => f())
}
export const useSettings = () => useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb) }, getSettings)
