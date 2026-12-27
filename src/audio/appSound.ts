import type { AppSound } from '../storage/settings'

/** 실제 건반(USB·블루투스)이 있는가. 다른 앱이 만드는 가상 포트는 제외 */
export const hasPiano = (devices: { type: string }[]) => devices.some(d => d.type === 'usb' || d.type === 'bluetooth')

/**
 * 기기에서 피아노 소리를 낼지 결정한다.
 * 자동: 피아노가 연결되면 끄고, 없으면 켠다. 감상 모드는 들으려고 켜는 것이므로 연결돼 있어도 낸다.
 */
export function appSoundOn(mode: AppSound, piano: boolean, listening: boolean): boolean {
  if (mode !== 'auto') return mode === 'on'
  return listening || !piano
}
