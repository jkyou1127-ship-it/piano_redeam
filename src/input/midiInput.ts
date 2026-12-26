import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { useSyncExternalStore } from 'react'
import { MidiStreamParser, type MidiMessage } from './midiStream'

export interface BleDevice { address: string; name: string }
interface NativeMidiPlugin {
  start(): Promise<{ supported: boolean; devices: NativeDevice[] }>
  scanBluetooth(): Promise<void>
  stopScan(): Promise<void>
  connectBluetooth(o: { address: string }): Promise<{ name: string }>
  addListener(ev: 'midi', cb: (e: { device: number; data: number[]; age: number }) => void): Promise<PluginListenerHandle>
  addListener(ev: 'devices', cb: (e: { devices: NativeDevice[] }) => void): Promise<PluginListenerHandle>
  addListener(ev: 'bleDevice', cb: (e: BleDevice) => void): Promise<PluginListenerHandle>
  addListener(ev: 'bleScanEnd', cb: (e: { error?: string }) => void): Promise<PluginListenerHandle>
}
interface NativeDevice { id: number; name: string; type: 'usb' | 'bluetooth' | 'virtual' }

export interface MidiStatus {
  supported: boolean
  devices: { name: string; type: string }[]
  ble: BleDevice[]
  scanning: boolean
  error: string
}

const native = registerPlugin<NativeMidiPlugin>('NativeMidi')
const isNative = Capacitor.isNativePlatform()
export const bleAvailable = isNative

let status: MidiStatus = { supported: false, devices: [], ble: [], scanning: false, error: '' }
const subs = new Set<() => void>()
const set = (p: Partial<MidiStatus>) => { status = { ...status, ...p }; subs.forEach(f => f()) }
export const useMidiStatus = () => useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb) }, () => status)

type Listener = (m: MidiMessage, perfMs: number) => void
const listeners = new Set<Listener>()
export const onMidi = (l: Listener) => { listeners.add(l); return () => void listeners.delete(l) }

let eventTime = 0
const makeParser = () => new MidiStreamParser(m => listeners.forEach(l => l(m, eventTime)))
let started: Promise<void> | null = null

/** 안드로이드에서는 MidiManager 플러그인, 브라우저에서는 Web MIDI를 쓴다. 꽂으면 자동 연결. */
export function startMidi(): Promise<void> {
  return started ??= (isNative ? startNative() : startWeb()).catch(e => {
    started = null
    set({ error: `MIDI를 시작하지 못했습니다: ${e?.message ?? e}` })
  })
}

async function startNative() {
  const parsers = new Map<number, MidiStreamParser>()
  await native.addListener('midi', e => {
    let p = parsers.get(e.device)
    if (!p) parsers.set(e.device, p = makeParser())
    eventTime = performance.now() - Math.min(50, Math.max(0, e.age)) // 네이티브→JS 전달 지연 보정
    p.push(e.data)
  })
  await native.addListener('devices', e => { parsers.clear(); set({ devices: e.devices }) })
  await native.addListener('bleDevice', d => {
    if (!status.ble.some(x => x.address === d.address)) set({ ble: [...status.ble, d] })
  })
  await native.addListener('bleScanEnd', e => set({ scanning: false, error: e.error ?? status.error }))
  const r = await native.start()
  set({ supported: r.supported, devices: r.devices, error: r.supported ? '' : '이 기기는 안드로이드 MIDI 기능을 지원하지 않습니다.' })
}

async function startWeb() {
  if (!navigator.requestMIDIAccess) { set({ error: '이 브라우저는 Web MIDI를 지원하지 않습니다.' }); return }
  const access = await navigator.requestMIDIAccess()
  const refresh = () => {
    const inputs = [...access.inputs.values()].filter(i => i.state === 'connected')
    for (const i of inputs) if (!i.onmidimessage) {
      const p = makeParser()
      i.onmidimessage = e => { if (e.data) { eventTime = e.timeStamp || performance.now(); p.push(e.data) } }
    }
    set({ supported: true, devices: inputs.map(i => ({ name: i.name ?? 'MIDI 입력', type: 'usb' })), error: '' })
  }
  access.onstatechange = refresh
  refresh()
}

export async function scanBle() {
  set({ ble: [], scanning: true, error: '' })
  try { await native.scanBluetooth() } catch (e) { set({ scanning: false, error: (e as Error).message }) }
}
export async function connectBle(d: BleDevice) {
  set({ error: '' })
  try { await native.stopScan(); await native.connectBluetooth({ address: d.address }) }
  catch (e) { set({ error: (e as Error).message }) }
  finally { set({ scanning: false }) }
}
