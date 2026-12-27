export type ThemeId = 'fire' | 'neon' | 'galaxy' | 'sakura' | 'gold' | 'ocean'
/** 튀는 입자의 모양 */
export type Shape = 'spark' | 'star' | 'petal' | 'bubble'

export interface Theme {
  id: ThemeId
  name: string
  right: string
  left: string
  /** 양손 이외 트랙 */
  extra: string[]
  /** 노트 화면 배경 (위, 아래) */
  sky: [string, string]
  lane: string
  white: string
  black: string
  line: string
  shape: Shape
  /** 배경 불길 무늬의 색: 어두운 곳 → 밝은 곳 */
  flame: string[]
  /** 배경에 떠다니는 것과 방향(+아래, −위) */
  ambient: { shape: Shape; colors: string[]; count: number; speed: number }
  ui: { bg: string; card: string; line: string; muted: string }
}

const EXTRA = ['#a6ff4d', '#ffb020', '#9d7bff', '#ff6b4a', '#4dffc3', '#ffe14d']
export const THEMES: Theme[] = [
  { id: 'fire', name: '불꽃', right: '#ff3b34', left: '#ff8a2b', extra: ['#ffe14d', '#ff7ab0', '#ffd0a0', '#c86bff', '#ff8a5c', '#fff0b0'], sky: ['#090302', '#1c0704'], lane: '255,110,90',
    white: '#f6e6dc', black: '#241310', line: '#ffc9b8', shape: 'spark', flame: ['#2a0500', '#8f2a05', '#d98a1e'],
    ambient: { shape: 'spark', colors: ['#ff7a2b', '#ffc04d'], count: 34, speed: -46 },
    ui: { bg: '#0a0403', card: '#1f0f0b', line: '#4a241a', muted: '#cfa596' } },
  { id: 'neon', name: '네온', right: '#22e6ff', left: '#ff3fa4', extra: EXTRA, sky: ['#05060f', '#0d1030'], lane: '130,150,255',
    white: '#dfe4f7', black: '#12152c', line: '#bff8ff', shape: 'spark', flame: ['#0a0a3c', '#1a3f8f', '#8a2f9e'],
    ambient: { shape: 'star', colors: ['#22e6ff', '#ff3fa4'], count: 22, speed: -9 },
    ui: { bg: '#05060f', card: '#0e1128', line: '#232850', muted: '#98a1cf' } },
  { id: 'galaxy', name: '은하수', right: '#8fb4ff', left: '#c77dff', extra: ['#7dffe0', '#ffd27d', '#ff8fc7', '#a0ffa0', '#ffffff', '#7dc8ff'], sky: ['#04030f', '#1b1046'], lane: '170,150,255',
    white: '#e4e0fa', black: '#17122e', line: '#e6dcff', shape: 'star', flame: ['#120a3c', '#4a2f9e', '#b06ad8'],
    ambient: { shape: 'star', colors: ['#ffffff', '#b9c8ff', '#e0b9ff'], count: 70, speed: 5 },
    ui: { bg: '#04030f', card: '#130e2b', line: '#30265c', muted: '#a9a0d4' } },
  { id: 'sakura', name: '벚꽃', right: '#ff9ecb', left: '#c9a2ff', extra: ['#ffe3a3', '#a8f0d0', '#ffb59e', '#a3d8ff', '#ffd0e6', '#d6ff9e'], sky: ['#12070f', '#341632'], lane: '255,180,220',
    white: '#fbeaf2', black: '#2a1626', line: '#ffe0ef', shape: 'petal', flame: ['#2e0a26', '#8a3a70', '#e89ac0'],
    ambient: { shape: 'petal', colors: ['#ffb7d5', '#ffd9e8'], count: 26, speed: 30 },
    ui: { bg: '#12070f', card: '#24111f', line: '#4b2842', muted: '#d0a5bf' } },
  { id: 'gold', name: '골드', right: '#ffd76a', left: '#e8dcc0', extra: ['#ff9d5c', '#9fd8c8', '#d9a0ff', '#ffb0a0', '#c8e88a', '#a0c4ff'], sky: ['#060504', '#1d1709'], lane: '255,215,130',
    white: '#f5efe0', black: '#1a160d', line: '#fff0c0', shape: 'star', flame: ['#1c1303', '#6e5214', '#d8b04a'],
    ambient: { shape: 'star', colors: ['#ffd76a', '#fff0c0'], count: 34, speed: -12 },
    ui: { bg: '#060504', card: '#17130a', line: '#3d331a', muted: '#bfb08a' } },
  { id: 'ocean', name: '심해', right: '#4dffd2', left: '#4da3ff', extra: ['#fff27a', '#ff9e80', '#c4a0ff', '#a6ff8a', '#ffa0d0', '#e0ffff'], sky: ['#01080f', '#04293c'], lane: '110,220,255',
    white: '#dff3f5', black: '#0b2029', line: '#c8fff2', shape: 'bubble', flame: ['#01202e', '#0a6078', '#4dd0c0'],
    ambient: { shape: 'bubble', colors: ['#6fe8ff', '#a8fff0'], count: 26, speed: -26 },
    ui: { bg: '#01080f', card: '#07202c', line: '#144455', muted: '#8dbcc9' } },
]
export const themeOf = (id: string): Theme => THEMES.find(t => t.id === id) ?? THEMES[0]

/** 화면 전체(버튼·카드 등)에 테마 색을 입힌다 */
export function applyTheme(id: string) {
  const t = themeOf(id), css = document.documentElement.style
  const vars: Record<string, string> = {
    '--bg': t.ui.bg, '--card': t.ui.card, '--line': t.ui.line, '--muted': t.ui.muted, '--cyan': t.right, '--pink': t.left, '--glow': `${t.right}66`, '--glow2': `${t.left}88`,
  }
  for (const k in vars) css.setProperty(k, vars[k])
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', t.ui.bg)
}
