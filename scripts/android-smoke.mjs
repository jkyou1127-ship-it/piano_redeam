// 에뮬레이터/기기에 APK를 설치하고 WebView 디버깅 포트로 접속해 핵심 흐름을 확인한다.
// 사용법: node scripts/android-smoke.mjs <apk>   (adb 필요, 추가 패키지 불필요)
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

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
  // 첫 실행 직후에는 WebView가 다시 만들어지며 연결이 끊길 수 있어, 첫 응답을 받을 때까지 다시 접속한다
  return probe = await until('WebView 접속', async () => {
    const pid = adb('shell', 'pidof', PKG).toString().trim()
    adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`)
    const list = await (await fetch('http://127.0.0.1:9333/json')).json()
    const target = list.find(t => t.type === 'page' && t.url.startsWith('https://localhost'))
    if (!target) return null
    const js = await connect(target.webSocketDebuggerUrl)
    return await js(`document.readyState === 'complete' && !!document.querySelector('.top')`) ? js : null
  })
}

async function connect(url) {
  const ws = new WebSocket(url)
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('WebView 연결 실패')) })
  let id = 0, closed = false
  const waiting = new Map()
  ws.onmessage = m => { const d = JSON.parse(m.data); waiting.get(d.id)?.ok(d); waiting.delete(d.id) }
  ws.onclose = () => { closed = true; for (const w of waiting.values()) w.no(new Error('WebView 연결이 끊겼습니다 (앱이 종료됐을 수 있음)')); waiting.clear() }
  return async expression => {
    if (closed) throw new Error('WebView 연결이 끊겼습니다 (앱이 종료됐을 수 있음)')
    const n = ++id
    const r = await new Promise((ok, no) => { waiting.set(n, { ok, no }); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } })) })
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text)
    return r.result.result.value
  }
}

async function main() {
  // 안드로이드가 전체 화면 앱에 처음 한 번 띄우는 안내창이 키 입력을 가로채지 않게 미리 확인 처리
  adb('shell', 'settings', 'put', 'secure', 'immersive_mode_confirmations', 'confirmed')
  adb('install', '-r', process.argv[2])
  adb('logcat', '-c')
  let js = await launch()
  const click = text => until(`버튼 "${text}"`, () => js(`(() => { const b = [...document.querySelectorAll('button')].find(b => !b.disabled && (b.ariaLabel === ${JSON.stringify(text)} || b.innerText.includes(${JSON.stringify(text)}))); b?.click(); return !!b })()`))

  console.log('WebView', await js('navigator.userAgent'))
  const midi = await js(`Capacitor.Plugins.NativeMidi.start()`)
  console.log('네이티브 MIDI', JSON.stringify(midi))
  if (typeof midi?.supported !== 'boolean') throw new Error('NativeMidi 플러그인이 응답하지 않습니다')

  const info = await js(`Capacitor.Plugins.Updater.info()`)
  console.log('업데이터', JSON.stringify(info))
  if (!(info?.versionCode > 0)) throw new Error('Updater 플러그인이 응답하지 않습니다')

  await click('데모 곡 추가')
  await until('곡 저장', () => js(`document.querySelectorAll('.songs li').length === 2`))
  shot('1-library')

  // 악보 PDF를 기기 안에서 읽어 채보로 만든다
  const pdf = readFileSync(new URL('../test/fixtures/ode.pdf', import.meta.url)).toString('base64')
  const began = Date.now()
  await js(`(() => {
    const d = new DataTransfer()
    d.items.add(new File([Uint8Array.from(atob('${pdf}'), c => c.charCodeAt(0))], 'sheet.pdf', { type: 'application/pdf' }))
    const i = document.querySelector('[data-testid=sheet]')
    i.files = d.files
    i.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await until('악보 인식', () => js(`(() => { const e = document.querySelector('.sheet .error'); if (e) return 'ERR ' + e.innerText; return document.querySelector('.sheet .btn.primary') ? 'ok' : '' })()`), 240000)
  const read = await js(`document.querySelector('.sheet-body').innerText`)
  console.log(`악보 인식 ${((Date.now() - began) / 1000).toFixed(1)}초:`, read.replace(/\n+/g, ' | '))
  if (!read.includes('16마디 · 94음')) throw new Error('악보 인식 결과가 다릅니다')
  shot('1b-sheet')
  await click('채보 만들기')
  await until('채보 저장', () => js(`!!document.querySelector('.modes')`))
  await click('뒤로')
  await until('목록 3곡', () => js(`document.querySelectorAll('.songs li').length === 3`))

  await click('환희의 송가')
  await click('감상')
  await until('재생 진행', () => js(`document.querySelector('.time')?.innerText.startsWith('0:03')`))
  shot('2-play')
  const view = await js(`[innerWidth, innerHeight, document.querySelector('canvas').width]`)
  console.log('연주 화면', view)
  console.log('초당 프레임', await js(`new Promise(ok => { let n = 0; const t = performance.now(); const f = () => { n++; performance.now() - t > 2000 ? ok(n / 2) : requestAnimationFrame(f) }; f() })`))
  if (!(view[0] > view[1])) throw new Error('연주 화면이 가로로 전환되지 않았습니다')

  // 녹화 → 갤러리 저장. 영상·소리 내용은 ffmpeg로 따로 확인한다
  await click('녹화 시작')
  await until('녹화 진행', () => js(`(() => { const e = document.querySelector('.notice'); if (e) throw new Error(e.innerText); return document.querySelector('.rec')?.innerText.trim() >= '0:06' })()`))
  await click('녹화 끝내고 저장')
  const notice = await until('녹화 저장', () => js(`(() => { const t = document.querySelector('.notice')?.innerText ?? ''; return t.includes('저장하는 중') ? '' : t })()`))
  console.log('녹화', notice.replace(/\n+/g, ' | '))
  if (!notice.includes('녹화를 저장했습니다')) throw new Error(notice)
  shot('2b-recorded')
  const file = adb('shell', 'ls', '/sdcard/Movies/NeonPiano/').toString().trim()
  console.log('갤러리 파일', file)
  if (!/^[^\n]+\.(mp4|webm)$/.test(file)) throw new Error('갤러리에 녹화 파일이 하나가 아닙니다')
  writeFileSync('smoke/recording.video', adb('exec-out', `cat '/sdcard/Movies/NeonPiano/${file}'`))

  await until('앱 창 포커스', () => focus().includes(PKG), 20000)
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK') // 일시정지
  await until('뒤로가기 → 일시정지', () => js(`!!document.querySelector('.bigplay')`))
  adb('shell', 'am', 'force-stop', PKG)
  js = await launch()
  await until('다시 켠 뒤에도 곡 유지', () => js(`document.querySelectorAll('.songs li').length === 3`))
  shot('3-after-restart')

  // 자동 업데이트: 최신 릴리스를 앱이 직접 내려받아 검증하고 설치 화면을 여는지 (릴리스가 없으면 건너뜀)
  const { rel } = await until('릴리스 목록', async () => ({ rel: await js(`fetch('https://api.github.com/repos/jkyou1127-ship-it/piano_redeam/releases?per_page=20').then(r => r.json())
    .then(l => Array.isArray(l) ? l.filter(r => /^build-\\d+$/.test(r.tag_name)).map(r => ({ code: Number(r.tag_name.slice(6)), url: r.assets[0]?.browser_download_url, sha256: r.assets[0]?.digest?.slice(7) }))[0] ?? null : { limited: l.message })`) }))
  if (!rel || rel.limited) { console.log('업데이트 검사 건너뜀', JSON.stringify(rel)); return }
  const bad = await js(`Capacitor.Plugins.Updater.download({ url: '${rel.url}', sha256: '${'0'.repeat(64)}', versionCode: ${rel.code} }).then(() => 'accepted', e => e.message)`)
  if (!bad.includes('손상')) throw new Error(`해시가 다른 파일을 거부하지 않았습니다: ${bad}`)
  await js(`Capacitor.Plugins.Updater.download({ url: '${rel.url}', sha256: '${rel.sha256}', versionCode: ${rel.code} })`)
  adb('shell', 'appops', 'set', PKG, 'REQUEST_INSTALL_PACKAGES', 'allow')
  await js(`Capacitor.Plugins.Updater.install()`)
  await until('설치 화면', () => /packageinstaller/i.test(focus()), 30000)
  shot('4-update')
  console.log('업데이트 다운로드·검증·설치 화면 확인', rel.code)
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
    console.error('화면:', await probe?.(`JSON.stringify(document.body.innerText.slice(0, 400))`))
    const pid = adb('shell', 'pidof', PKG).toString().trim()
    console.error(adb('logcat', '-d', `--pid=${pid}`, '-t', '200').toString())
  } catch (err) { console.error('진단 실패', err.message) }
  process.exit(1)
}
