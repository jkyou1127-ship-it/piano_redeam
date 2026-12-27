/** 악보 한 쪽을 모델 입력 크기(오선 간격 12px)로 맞추고 오선을 찾는다 */

export interface Gray { w: number; h: number; data: Float32Array } // 0=흰 종이, 1=잉크
export interface Staff {
  /** 가운데 열 기준 맨 윗줄 y */
  top: number
  x0: number
  x1: number
  /** STEP 간격으로 잰 오선의 세로 어긋남(스캔 휨 보정) */
  shift: Float32Array
}

export const D = 12
const STEP = 6

export const lineY = (s: Staff, line: number, x: number) => {
  const i = Math.min(s.shift.length - 1, Math.max(0, Math.round(x / STEP)))
  return s.top + s.shift[i] + line * D
}

/** RGBA → 잉크 농도. 종이의 누런 색·그림자는 배경 추정으로 없앤다 */
export function toInk(rgba: Uint8ClampedArray, w: number, h: number): Gray {
  const g = new Float32Array(w * h)
  for (let i = 0; i < g.length; i++) {
    const a = rgba[i * 4 + 3] / 255
    g[i] = (rgba[i * 4] * 0.3 + rgba[i * 4 + 1] * 0.59 + rgba[i * 4 + 2] * 0.11) * a + 255 * (1 - a)
  }
  const B = 48
  const bw = Math.ceil(w / B), bh = Math.ceil(h / B)
  const bg = new Float32Array(bw * bh)
  const hist = new Uint32Array(256)
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    hist.fill(0)
    let n = 0
    for (let y = by * B; y < Math.min(h, by * B + B); y += 2) for (let x = bx * B; x < Math.min(w, bx * B + B); x += 2) { hist[g[y * w + x] | 0]++; n++ }
    let k = 255, c = 0
    while (k > 0 && (c += hist[k]) < n * 0.25) k--
    bg[by * bw + bx] = k
  }
  // 사진·검은 영역처럼 블록 전체가 어두우면 이웃의 밝은 값을 따른다
  const smooth = new Float32Array(bw * bh)
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    let m = 0
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = y + dy, xx = x + dx
      if (yy >= 0 && yy < bh && xx >= 0 && xx < bw) m = Math.max(m, bg[yy * bw + xx])
    }
    smooth[y * bw + x] = Math.max(80, m)
  }
  let dark = 255
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const fy = Math.min(bh - 1, Math.max(0, y / B - 0.5)), y0 = fy | 0, y1 = Math.min(bh - 1, y0 + 1), ty = fy - y0
    for (let x = 0; x < w; x++) {
      const fx = Math.min(bw - 1, Math.max(0, x / B - 0.5)), x0 = fx | 0, x1 = Math.min(bw - 1, x0 + 1), tx = fx - x0
      const b = (smooth[y0 * bw + x0] * (1 - tx) + smooth[y0 * bw + x1] * tx) * (1 - ty) + (smooth[y1 * bw + x0] * (1 - tx) + smooth[y1 * bw + x1] * tx) * ty
      out[y * w + x] = Math.max(0, 1 - g[y * w + x] / b)
    }
  }
  // 흐린 스캔은 가장 진한 잉크가 1이 되도록 늘린다
  hist.fill(0)
  let n = 0
  for (let i = 0; i < out.length; i += 3) if (out[i] > 0.2) { hist[Math.min(255, (out[i] * 255) | 0)]++; n++ }
  for (let c = 0; dark > 60 && (c += hist[dark]) < n * 0.2;) dark--
  const k = 255 / Math.max(100, dark)
  if (k > 1.02) for (let i = 0; i < out.length; i++) out[i] = Math.min(1, out[i] * k)
  return { w, h, data: out }
}

/** 세로 방향 "선 두께 + 여백"의 최빈값 = 오선 간격(px). 오선이 없으면 0 */
export function staffSpacing(g: Gray): number {
  const { w, h, data } = g
  const hist = new Float32Array(120)
  for (let x = 2; x < w; x += 3) {
    let start = -1, prev = -1, prevLen = 0
    for (let y = 0; y < h; y++) {
      const on = data[y * w + x] > 0.4
      if (on && start < 0) start = y
      else if (!on && start >= 0) {
        const len = y - start
        const gap = start - prev
        if (prev >= 0 && gap < 119 && len < gap * 0.4 && prevLen < gap * 0.4) hist[gap]++
        prev = start; prevLen = len; start = -1
      }
    }
  }
  let best = 0, score = 0
  for (let i = 5; i < 118; i++) {
    const s = hist[i - 1] + hist[i] + hist[i + 1]
    if (s > score) { score = s; best = i }
  }
  if (score < w * 0.25) return 0
  let sum = 0, wt = 0
  for (let i = best - 1; i <= best + 1; i++) { sum += hist[i] * i; wt += hist[i] }
  return sum / wt
}

/** 기울기(라디안): 가로 투영이 가장 날카로워지는 각 */
export function skewAngle(g: Gray): number {
  const { w, h, data } = g
  const cols = 60
  const score = (tan: number) => {
    const row = new Float32Array(h)
    for (let c = 0; c < cols; c++) {
      const x = Math.floor((c + 0.5) * w / cols)
      const off = Math.round((x - w / 2) * tan)
      for (let y = Math.max(0, -off); y < Math.min(h, h - off); y++) row[y] += data[(y + off) * w + x]
    }
    let s = 0
    for (let y = 1; y < h; y++) s += (row[y] - row[y - 1]) ** 2
    return s
  }
  let best = 0, bs = score(0) * 1.02
  for (let a = -3; a <= 3; a += 0.15) { const s = score(Math.tan(a * Math.PI / 180)); if (s > bs) { bs = s; best = a } }
  for (let a = best - 0.12, c = best; a <= c + 0.121; a += 0.04) { const s = score(Math.tan(a * Math.PI / 180)); if (s > bs) { bs = s; best = a } }
  return best * Math.PI / 180
}

/** 회전 보정과 배율 조정을 한 번에. 축소 시 계단이 생기지 않게 면적 평균을 쓴다 */
export function resample(g: Gray, scale: number, angle: number): Gray {
  const w = Math.round(g.w * scale), h = Math.round(g.h * scale)
  const out = new Float32Array(w * h)
  const c = Math.cos(angle), s = Math.sin(angle), inv = 1 / scale
  const n = Math.max(1, Math.ceil(inv)), sub: number[] = []
  for (let i = 0; i < n; i++) sub.push((i + 0.5) / n - 0.5)
  const at = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y)
    if (xi < 0 || yi < 0 || xi >= g.w - 1 || yi >= g.h - 1) return 0
    const fx = x - xi, fy = y - yi, i = yi * g.w + xi, d = g.data
    return (d[i] * (1 - fx) + d[i + 1] * fx) * (1 - fy) + (d[i + g.w] * (1 - fx) + d[i + g.w + 1] * fx) * fy
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0
    for (const sy of sub) for (const sx of sub) {
      const dx = (x + sx + 0.5 - w / 2) * inv, dy = (y + sy + 0.5 - h / 2) * inv
      v += at(dx * c - dy * s + g.w / 2 - 0.5, dx * s + dy * c + g.h / 2 - 0.5)
    }
    out[y * w + x] = v / (n * n)
  }
  return { w, h, data: out }
}

export function findStaves(g: Gray): Staff[] {
  const { w, h, data } = g
  const R = 18
  const n = Math.ceil(w / STEP)
  // L[i,y]: 가로로 긴 잉크의 세기(선 주변보다 진한 정도)
  const L = new Float32Array(n * h)
  for (let y = 2; y < h - 2; y++) {
    const pre = new Float32Array(w + 1)
    for (let x = 0; x < w; x++) pre[x + 1] = pre[x] + Math.max(0, Math.max(data[y * w + x], (data[(y - 1) * w + x] + data[(y + 1) * w + x]) / 2) - 0.6 * Math.max(0, Math.min(data[(y - 2) * w + x], data[(y + 2) * w + x])))
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i * STEP - R), b = Math.min(w, i * STEP + R)
      L[y * n + i] = (pre[b] - pre[a]) / (2 * R)
    }
  }
  const comb = (i: number, y: number) => {
    let mn = 9, sum = 0
    for (let k = 0; k < 5; k++) {
      const yy = Math.round(y + k * D)
      if (yy < 1 || yy >= h - 1) return 0
      const v = L[yy * n + i]
      mn = Math.min(mn, Math.max(v, L[(yy - 1) * n + i] * 0.8, L[(yy + 1) * n + i] * 0.8)); sum += v
    }
    return mn * 0.7 + (sum / 5) * 0.3
  }
  const prof = new Float32Array(h)
  for (let y = 2; y < h - 4 * D - 2; y++) for (let i = 0; i < n; i++) { const v = comb(i, y); if (v > 0.25) prof[y] += v }
  const taken = new Uint8Array(h)
  const staves: Staff[] = []
  let peak = 0
  for (const v of prof) peak = Math.max(peak, v)
  for (;;) {
    let by = -1, bv = Math.max(n * 0.07, peak * 0.14)
    for (let y = 2; y < h - 50; y++) if (!taken[y] && prof[y] > bv) { bv = prof[y]; by = y }
    if (by < 0) break
    for (let y = Math.max(0, by - 5 * D); y < Math.min(h, by + 5 * D); y++) taken[y] = 1
    // 가장 또렷한 열에서 시작해 좌우로 따라간다
    const shift = new Float32Array(n), ok = new Uint8Array(n)
    let si = 0, sv = 0
    for (let i = 4; i < n - 4; i++) { const v = comb(i, by) + comb(i - 4, by) + comb(i + 4, by); if (v > sv) { sv = v; si = i } }
    const base = comb(si, by)
    for (const dir of [1, -1]) {
      let cur = 0
      for (let i = si; i >= 0 && i < n; i += dir) {
        let best = cur, bs = comb(i, by + cur) + 0.03
        for (const o of [-0.5, 0.5, -1, 1]) { const s = comb(i, by + cur + o); if (s > bs) { bs = s; best = cur + o } }
        if (bs > base * 0.35) { cur = best; ok[i] = 1 }
        shift[i] = cur
      }
    }
    // 가장 긴 연속 구간이 오선의 좌우 끝
    let x0 = 0, x1 = -1
    for (let i = 0; i < n;) {
      if (!ok[i]) { i++; continue }
      let j = i, gap = 0, end = i
      while (j < n && gap < 6) { if (ok[j]) { gap = 0; end = j } else gap++; j++ }
      if (end - i > x1 - x0) { x0 = i; x1 = end }
      i = j
    }
    if ((x1 - x0) * STEP < 10 * D) continue
    staves.push({ top: by, x0: x0 * STEP, x1: x1 * STEP, shift })
  }
  return staves.sort((a, b) => a.top - b.top)
}
