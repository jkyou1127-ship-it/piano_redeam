import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { useSyncExternalStore } from 'react'
import { getSettings } from './storage/settings'

const REPO = 'jkyou1127-ship-it/piano_redeam'

interface UpdaterPlugin {
  info(): Promise<{ versionCode: number; versionName: string; downloaded: number }>
  download(o: { url: string; sha256: string; versionCode: number }): Promise<void>
  install(): Promise<void>
  addListener(ev: 'progress', cb: (e: { p: number }) => void): Promise<PluginListenerHandle>
}
const native = registerPlugin<UpdaterPlugin>('Updater')
export const updatable = Capacitor.isNativePlatform()

export interface UpdateState {
  phase: 'idle' | 'checking' | 'latest' | 'found' | 'downloading' | 'ready' | 'error'
  progress: number
  current: string
  next: string
  error: string
}
let state: UpdateState = { phase: 'idle', progress: 0, current: '', next: '', error: '' }
const subs = new Set<() => void>()
const set = (p: Partial<UpdateState>) => { state = { ...state, ...p }; subs.forEach(f => f()) }
export const useUpdate = () => useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb) }, () => state)

export interface Release { tag_name: string; name?: string | null; draft?: boolean; prerelease?: boolean; assets: { name: string; browser_download_url: string; digest?: string | null }[] }
export interface Found { code: number; name: string; url: string; sha256: string }

/** 자동 빌드 릴리스(build-번호) 가운데 지금보다 새로운 것 중 최신 */
export function pickUpdate(list: Release[], current: number): Found | null {
  let best: Found | null = null
  for (const r of list) {
    const m = /^build-(\d+)$/.exec(r.tag_name)
    const a = r.assets.find(a => a.name === 'NeonPiano.apk')
    const sum = /^sha256:([0-9a-f]{64})$/.exec(a?.digest ?? '')
    if (!m || !a || !sum || r.draft || r.prerelease || !a.browser_download_url.startsWith(`https://github.com/${REPO}/releases/download/`)) continue
    const code = Number(m[1])
    if (code > current && code > (best?.code ?? 0)) best = { code, name: r.name || r.tag_name, url: a.browser_download_url, sha256: sum[1] }
  }
  return best
}

let found: Found | null = null
let busy = false

/** 새 버전을 찾아 내려받는다. manual이 아니면 실패해도 조용히 넘어간다(오프라인 등) */
export async function checkUpdate(manual = false): Promise<void> {
  if (!updatable || busy || state.phase === 'ready' && !manual) return
  if (!manual && !getSettings().autoUpdate) return
  busy = true
  try {
    set({ phase: 'checking', error: '' })
    const me = await native.info()
    set({ current: me.versionName })
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' })
    if (!res.ok) throw new Error(res.status === 403 || res.status === 429 ? '확인 요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.' : `서버 응답 ${res.status}`)
    found = pickUpdate(await res.json() as Release[], me.versionCode)
    if (!found) { set({ phase: 'latest' }); return }
    set({ next: found.name })
    if (me.downloaded === found.code) { set({ phase: 'ready' }); return }
    await fetchApk()
  } catch (e) {
    set(manual || state.phase === 'downloading' ? { phase: 'error', error: e instanceof Error ? e.message : String(e) } : { phase: 'idle' })
  } finally { busy = false }
}

async function fetchApk() {
  if (!found) return
  set({ phase: 'downloading', progress: 0 })
  const h = await native.addListener('progress', e => set({ progress: e.p }))
  try {
    await native.download({ url: found.url, sha256: found.sha256, versionCode: found.code })
    set({ phase: 'ready' })
  } finally { void h.remove() }
}

export async function installUpdate(): Promise<void> {
  try { await native.install() } catch (e) { set({ phase: 'error', error: e instanceof Error ? e.message : String(e) }) }
}
export async function loadVersion() {
  if (updatable && !state.current) try { set({ current: (await native.info()).versionName }) } catch { /* 표시만 생략 */ }
}
