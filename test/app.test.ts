import { describe, expect, it } from 'vitest'
import { appSoundOn, hasPiano } from '../src/audio/appSound'
import { dataUrlBody, pickFormat, videoName, videoSize } from '../src/record/format'
import { pickUpdate, type Release } from '../src/update'

describe('기기 피아노 소리', () => {
  it('자동: 피아노가 있으면 끄고 없으면 켠다', () => {
    expect([appSoundOn('auto', true, false), appSoundOn('auto', false, false), appSoundOn('auto', true, true)]).toEqual([false, true, true])
    expect([appSoundOn('on', true, false), appSoundOn('off', false, true)]).toEqual([true, false])
  })
  it('가상 MIDI 포트는 피아노로 치지 않는다', () => {
    expect([hasPiano([]), hasPiano([{ type: 'virtual' }]), hasPiano([{ type: 'virtual' }, { type: 'bluetooth' }])]).toEqual([false, false, true])
  })
})

describe('업데이트 고르기', () => {
  const rel = (n: string, over: object = {}, asset: object = {}): Release => ({
    tag_name: n, name: `앱 ${n}`, ...over,
    assets: [{ name: 'NeonPiano.apk', digest: `sha256:${'a'.repeat(64)}`, browser_download_url: `https://github.com/jkyou1127-ship-it/piano_redeam/releases/download/${n}/NeonPiano.apk`, ...asset }],
  })
  it('가장 새로운 빌드를 고른다', () => {
    expect(pickUpdate([rel('build-9'), rel('build-12'), rel('v9.9.9'), rel('build-10')], 8)?.code).toBe(12)
    expect(pickUpdate([rel('build-9')], 9)).toBeNull()
  })
  it('초안·해시 없음·다른 주소는 무시한다', () => {
    expect(pickUpdate([rel('build-20', { draft: true }), rel('build-21', {}, { digest: null }), rel('build-22', {}, { browser_download_url: 'https://evil.example/NeonPiano.apk' })], 1)).toBeNull()
  })
})

describe('녹화 형식', () => {
  it('MP4를 우선하고 안 되면 WebM, 둘 다 안 되면 없음', () => {
    expect([pickFormat(() => true)?.ext, pickFormat(m => m.startsWith('video/webm'))?.ext, pickFormat(() => false)]).toEqual(['mp4', 'webm', null])
  })
  it('긴 변 1280 이하, 16의 배수', () => {
    expect([videoSize(2400, 1000), videoSize(1000, 2400), videoSize(740, 314)]).toEqual([[1280, 528], [528, 1280], [736, 320]])
  })
  it('형식 이름에 쉼표가 있어도 영상 데이터만 꺼낸다', () => {
    expect(dataUrlBody('data:video/webm;codecs=vp8,opus;base64,GkXf')).toBe('GkXf')
  })
  it('파일 이름에 쓸 수 없는 글자를 뺀다', () => {
    expect(videoName('a/b: "c"?', new Date(2026, 0, 2, 3, 4, 5), 'mp4')).toBe('a b c 20260102-030405.mp4')
  })
})
