const BLACK = [false, true, false, true, false, false, true, false, true, false, true, false]
const WHITE_IDX = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6]
export const isBlack = (m: number) => BLACK[m % 12]
/** 흰건반 번호 (검은건반은 바로 왼쪽 흰건반 번호) */
export const whiteIndex = (m: number) => Math.floor(m / 12) * 7 + WHITE_IDX[m % 12]
const WHITE_MIDI = [0, 2, 4, 5, 7, 9, 11]
export const whiteToMidi = (w: number) => Math.floor(w / 7) * 12 + WHITE_MIDI[((w % 7) + 7) % 7]
export const LOW = 21, HIGH = 108

export interface View { off: number; count: number }
export const FULL_VIEW: View = { off: whiteIndex(LOW), count: 52 }

/** 음역을 감싸는 보기 범위. 너무 좁아지지 않게 최소 흰건반 수를 보장하고 88건반 안으로 맞춘다. */
export function viewFor(low: number, high: number, minWhites = 14): View {
  const a = whiteIndex(Math.max(LOW, Math.min(low, high)))
  const b = whiteIndex(Math.min(HIGH, Math.max(low, high))) + (isBlack(high) ? 1 : 0)
  const count = Math.min(52, Math.max(minWhites, b - a + 1))
  const off = Math.min(Math.max(FULL_VIEW.off, a - (count - (b - a + 1)) / 2), FULL_VIEW.off + 52 - count)
  return { off: Math.round(off), count }
}

export class KeyLayout {
  constructor(public view: View, public width: number) {}
  get whiteW() { return this.width / this.view.count }
  get blackW() { return this.whiteW * 0.62 }
  w(m: number) { return isBlack(m) ? this.blackW : this.whiteW }
  x(m: number) {
    const left = (whiteIndex(m) - this.view.off) * this.whiteW
    return isBlack(m) ? left + this.whiteW - this.blackW / 2 : left
  }
  center(m: number) { return this.x(m) + this.w(m) / 2 }
  visible(m: number) { const x = this.x(m); return m >= LOW && m <= HIGH && x + this.w(m) > 0.5 && x < this.width - 0.5 }

  /** x좌표의 건반. inBlackZone이면 검은건반 우선 */
  hit(x: number, inBlackZone: boolean): number | null {
    const w = Math.floor(x / this.whiteW + this.view.off)
    const white = whiteToMidi(w)
    if (inBlackZone) {
      for (const b of [white - 1, white + 1]) {
        if (b >= LOW && b <= HIGH && isBlack(b) && x >= this.x(b) && x <= this.x(b) + this.blackW) return b
      }
    }
    return white >= LOW && white <= HIGH ? white : null
  }

  /** 터치 보정: 손가락 근처의 "지금 눌러야 할" 건반으로 끌어당긴다 */
  snap(x: number, raw: number | null, expected: number[]): number | null {
    if (raw !== null && expected.includes(raw)) return raw
    const reach = Math.max(26, this.whiteW * 0.85)
    let best = raw, d = reach
    for (const m of expected) {
      const dist = Math.abs(this.center(m) - x)
      if (dist < d) { d = dist; best = m }
    }
    return best
  }
}
