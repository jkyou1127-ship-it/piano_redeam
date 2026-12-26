import { App as CapApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { KeepAwake } from '@capacitor-community/keep-awake'
import { ScreenOrientation } from '@capacitor/screen-orientation'
import { useEffect, useRef } from 'react'

const native = Capacitor.isNativePlatform()

/** 안드로이드 뒤로가기. 가장 나중에 열린 화면이 먼저 처리한다. */
const stack: (() => void)[] = []
if (native) void CapApp.addListener('backButton', () => {
  const top = stack[stack.length - 1]
  if (top) top()
  else void CapApp.minimizeApp()
})
export function useBack(handler: (() => void) | null) {
  const ref = useRef(handler)
  ref.current = handler
  const on = handler !== null
  useEffect(() => {
    if (!on) return
    const f = () => ref.current?.()
    stack.push(f)
    return () => { stack.splice(stack.indexOf(f), 1) }
  }, [on])
}

export function lockLandscape(lock: boolean) {
  if (!native) return
  void (lock ? ScreenOrientation.lock({ orientation: 'landscape' }) : ScreenOrientation.unlock()).catch(() => {})
}
export function keepAwake(on: boolean) {
  if (!native) return
  void (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep()).catch(() => {})
}
