export interface Format { mime: string; ext: 'mp4' | 'webm' }

/** 갤러리·메신저에서 잘 열리는 순서. MP4를 못 만드는 구형 WebView에서는 WebM으로 저장한다.
 *  WebM 속 H.264는 안드로이드 기본 재생기가 열지 못해 VP8만 쓴다 */
const FORMATS: Format[] = [
  { mime: 'video/mp4;codecs=avc1.42E01F,mp4a.40.2', ext: 'mp4' },
  { mime: 'video/mp4;codecs=avc1.4D401F,mp4a.40.2', ext: 'mp4' },
  { mime: 'video/mp4;codecs=avc1.42E01F,opus', ext: 'mp4' },
  { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
  { mime: 'video/webm', ext: 'webm' },
]
export const pickFormat = (ok: (mime: string) => boolean): Format | null => FORMATS.find(f => ok(f.mime)) ?? null

/** 긴 변 1280, 인코더가 좋아하는 16의 배수 */
export function videoSize(w: number, h: number): [number, number] {
  const k = Math.min(1, 1280 / Math.max(w, h))
  const f = (v: number) => Math.max(16, Math.round(v * k / 16) * 16)
  return [f(w), f(h)]
}

export function videoName(title: string, now: Date, ext: string): string {
  const p = (n: number) => String(n).padStart(2, '0')
  const safe = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || '연주'
  return `${safe} ${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}.${ext}`
}

/** data URL의 base64 부분. 형식 이름(codecs=vp8,opus)에도 쉼표가 있으므로 마지막 쉼표를 기준으로 자른다 */
export const dataUrlBody = (url: string) => url.slice(url.lastIndexOf(',') + 1)
