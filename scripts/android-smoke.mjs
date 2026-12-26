// 에뮬레이터/기기에 APK를 설치하고 WebView 디버깅 포트로 접속해 핵심 흐름을 확인한다.
// 사용법: node scripts/android-smoke.mjs <apk>   (adb 필요, 추가 패키지 불필요)
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'

const PKG = 'com.neonpiano.app'
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 64e6 })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const shot = name => writeFileSync(`smoke/${name}.png`, adb('exec-out', 'screencap', '-p'))
mkdirSync('smoke', { recursive: true })

async function until(what, f, ms = 60000) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    try { last = await f(); if (last) return last } catch (e) { last = e.message }
    await sleep(500)
  }
  throw new Error(`시간 초과: ${what} (마지막 값: ${JSON.stringify(last)})`)
}

const focus = () => adb('shell', 'dumpsys window | grep mCurrentFocus').toString().trim()
let probe = null

/** 앱을 켜고 WebView에 접속해 JS 실행 함수를 돌려준다 */
async function launch() {
  adb('shell', 'am', 'start', '-W', '-n', `${PKG}/.MainActivity`)
  const target = await until('WebView 접속', async () => {
    const pid = adb('shell', 'pidof', PKG).toString().trim()
    adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`)
    const list = await (await fetch('http://127.0.0.1:9333/json')).json()
    return list.find(t => t.type === 'page' && t.url.startsWith('https://localhost'))
  })
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no })
  let id = 0
  const waiting = new Map()
  ws.onmessage = m => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); waiting.delete(d.id) }
  return probe = async expression => {
    const n = ++id
    const r = await new Promise(ok => { waiting.set(n, ok); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } })) })
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text)
    return r.result.result.value
  }
}

async function main() {
  adb('install', '-r', process.argv[2])
  adb('logcat', '-c')
  let js = await launch()
  const click = text => until(`버튼 "${text}"`, () => js(`(() => { const b = [...document.querySelectorAll('button')].find(b => !b.disabled && (b.ariaLabel === ${JSON.stringify(text)} || b.innerText.includes(${JSON.stringify(text)}))); b?.click(); return !!b })()`))

  console.log('WebView', await js('navigator.userAgent'))
  const midi = await js(`Capacitor.Plugins.NativeMidi.start()`)
  console.log('네이티브 MIDI', JSON.stringify(midi))
  if (typeof midi?.supported !== 'boolean') throw new Error('NativeMidi 플러그인이 응답하지 않습니다')

  await click('데모 곡 추가')
  await until('곡 저장', () => js(`document.querySelectorAll('.songs li').length === 2`))
  shot('1-library')
  await click('환희의 송가')
  await click('감상')
  await until('재생 진행', () => js(`document.querySelector('.time')?.innerText.startsWith('0:03')`))
  shot('2-play')
  const view = await js(`[innerWidth, innerHeight, document.querySelector('canvas').width]`)
  console.log('연주 화면', view)
  if (!(view[0] > view[1])) throw new Error('연주 화면이 가로로 전환되지 않았습니다')

  // 첫 전체 화면 안내 같은 시스템 창이 키를 가져가면 먼저 닫는다
  await until('앱 창 포커스', () => {
    const f = focus()
    console.log('포커스', f)
    if (f.includes(PKG)) return true
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
    return false
  }, 20000)
  await js(`window.__back = 0; document.addEventListener('backbutton', () => window.__back++)`)
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK') // 일시정지
  await until('뒤로가기 → 일시정지', () => js(`!!document.querySelector('.bigplay')`))
  adb('shell', 'am', 'force-stop', PKG)
  js = await launch()
  await until('다시 켠 뒤에도 곡 유지', () => js(`document.querySelectorAll('.songs li').length === 2`))
  shot('3-after-restart')
}

try {
  await main()
  const crash = adb('logcat', '-d', '-b', 'crash').toString()
  if (crash.includes(PKG)) throw new Error(`앱 충돌:\n${crash}`)
  console.log('스모크 테스트 통과')
  process.exit(0)
} catch (e) {
  console.error(e)
  try { shot('error') } catch { /* 화면을 찍을 수 없음 */ }
  try {
    console.error('포커스:', focus())
    console.error('화면:', await probe?.(`JSON.stringify({ back: window.__back, text: document.body.innerText.slice(0, 400) })`))
    const pid = adb('shell', 'pidof', PKG).toString().trim()
    console.error(adb('logcat', '-d', `--pid=${pid}`, '-t', '200').toString())
  } catch (err) { console.error('진단 실패', err.message) }
  process.exit(1)
}
