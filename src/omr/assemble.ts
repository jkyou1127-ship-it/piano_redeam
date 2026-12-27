import type { Sym } from './detect'
import { D, lineY, type Staff } from './page'
import { solveMeasure, type Ev } from './rhythm'

export interface OmrNote { midi: number; onset: number; dur: number; staff: number }
export interface OmrMeasure { len: number; staves: number; notes: OmrNote[]; doubtful: boolean; repeatStart: boolean; repeatEnd: boolean }
export interface OmrScore { measures: OmrMeasure[]; staves: number }

/** 0~255로 줄여 담은 그림. 긴 악보도 메모리에 다 올려 둘 수 있게 한다 */
export interface Gray { w: number; h: number; data: Uint8Array }
export interface Maps { w: number; h: number; beam: Uint8Array; stem: Uint8Array; slur: Uint8Array }
export interface PageData { ink: Gray; maps: Maps; staves: Staff[]; syms: Sym[] }

interface Head { x: number; y: number; pos: number; c: string; acc: number | null; dots: number; tiePrev: boolean; tieNext: boolean; midi: number; stem: Stem | null }
interface Stem { x: number; y0: number; y1: number; heads: Head[]; up: boolean; tip: number; level: number; group: number }
interface Placed extends Sym { pos: number; /** 아래에 8이 붙은(한 옥타브 낮은) 높은음자리표 */ low?: boolean }
interface Bar { x: number; x0: number; x1: number; dotsLeft: boolean; dotsRight: boolean }
type Clef = 'g' | 'g8' | 'f' | 'c3' | 'c4'
interface RawMeasure { staves: { evs: Ev[]; full: boolean; heads: Head[]; line: Staff }[]; time: number | null; repeatStart: boolean; repeatEnd: boolean; x1: number; lastOfSystem: boolean; page: PageData }

const STEP_SEMI = [0, 2, 4, 5, 7, 9, 11]
/** 맨 아랫줄의 온음계 번호 (옥타브*7+계이름) */
const BASE: Record<Clef, number> = { g: 4 * 7 + 2, g8: 3 * 7 + 2, f: 2 * 7 + 4, c3: 3 * 7 + 3, c4: 3 * 7 + 1 }
const SHARPS = [3, 0, 4, 1, 5, 2, 6], FLATS = [6, 2, 5, 1, 4, 0, 3]
const ACC: Record<string, number> = { sharp: 1, flat: -1, natural: 0, dsharp: 2, dflat: -2 }
const isHead = (c: string) => c === 'black' || c === 'half' || c === 'whole'

const map = (m: Maps, a: Uint8Array, x: number, y: number) => {
  const xi = Math.round(x / 2 - 0.25), yi = Math.round(y / 2 - 0.25)
  return xi < 0 || yi < 0 || xi >= m.w || yi >= m.h ? 0 : a[yi * m.w + xi] / 255
}
const inkAt = (g: Gray, x: number, y: number) => {
  const xi = Math.round(x), yi = Math.round(y)
  return xi < 0 || yi < 0 || xi >= g.w || yi >= g.h ? 0 : g.data[yi * g.w + xi] / 255
}

/** 세로줄로 이어진 오선끼리 묶는다 (피아노 = 두 단) */
export function groupSystems(p: PageData): Staff[][] {
  const out: Staff[][] = []
  for (const s of p.staves) {
    const prev = out[out.length - 1]?.[out[out.length - 1].length - 1]
    let joined = false
    if (prev && s.top - prev.top < 26 * D) {
      const x0 = Math.max(prev.x0, s.x0) - D, x1 = Math.min(prev.x1, s.x1) + D
      for (let x = x0; x <= x1 && !joined; x++) {
        const a = lineY(prev, 4, x) + 2, b = lineY(s, 0, x) - 2
        let n = 0, on = 0
        for (let y = a; y < b; y++, n++) if (Math.max(inkAt(p.ink, x, y), inkAt(p.ink, x - 1, y), inkAt(p.ink, x + 1, y)) > 0.4) on++
        joined = n > 6 && on / n > 0.94
      }
    }
    if (joined) out[out.length - 1].push(s)
    else out.push([s])
  }
  return out
}

function findBars(p: PageData, sys: Staff[]): Bar[] {
  const x0 = Math.min(...sys.map(s => s.x0)), x1 = Math.max(...sys.map(s => s.x1))
  const score = (x: number) => {
    let worst = 1
    for (const s of sys) {
      let v = 0, v2 = 0
      const a = lineY(s, 0, x), n = 4 * D
      for (let y = 1; y < n; y += 1) {
        const k = Math.min(map(p.maps, p.maps.beam, x, a + y), map(p.maps, p.maps.stem, x, a + y))
        v += k; if (Math.max(inkAt(p.ink, x, a + y), inkAt(p.ink, x - 1, a + y), inkAt(p.ink, x + 1, a + y)) > 0.4) v2++
      }
      worst = Math.min(worst, (v / (n - 1)) * (v2 / (n - 1)) ** 3)
    }
    return worst
  }
  const bars: Bar[] = []
  for (let x = x0 - 6; x <= x1 + 8; x++) {
    const s = score(x)
    if (s < 0.4) continue
    const last = bars[bars.length - 1]
    if (last && x - last.x1 < D * 1.1) { last.x1 = x; last.x = (last.x0 + x) / 2 }
    else bars.push({ x, x0: x, x1: x, dotsLeft: false, dotsRight: false })
  }
  return bars
}

interface State { clef: Clef[]; key: number[]; time: number | null }

function clefOf(s: Placed): Clef {
  return s.c === 'gclef' ? (s.low ? 'g8' : 'g') : s.c === 'fclef' ? 'f' : s.pos > 5 ? 'c4' : 'c3'
}

/** 조표: 자리 순서(파도솔레라미시 …)가 맞는 것만 센다 */
function readKey(accs: Placed[], clef: Clef): { key: number; used: Placed[] } {
  const used: Placed[] = []
  if (!accs.length || (accs[0].c !== 'sharp' && accs[0].c !== 'flat')) return { key: 0, used }
  const order = accs[0].c === 'sharp' ? SHARPS : FLATS
  for (const a of accs) {
    if (a.c !== accs[0].c || used.length >= 7) break
    if (used.length && a.x - used[used.length - 1].x > 1.9 * D) break
    const step = (((BASE[clef] + Math.round(a.pos)) % 7) + 7) % 7
    const near = [Math.floor(a.pos), Math.ceil(a.pos)].some(q => (((BASE[clef] + q) % 7) + 7) % 7 === order[used.length])
    if (step !== order[used.length] && !near) break
    used.push(a)
  }
  return { key: accs[0].c === 'sharp' ? used.length : -used.length, used }
}

function readTime(d: Placed[]): number | null {
  const c = d.find(s => (s.c === 'tC' || s.c === 'tCut') && s.p > 0.6 && Math.abs(s.pos - 4) < 1.2)
  if (c) return 4
  const dig = d.filter(s => /^t\d$/.test(s.c) && s.p > 0.45).sort((a, b) => a.x - b.x)
  const up = dig.filter(s => s.pos > 4.2 && s.pos < 8), lo = dig.filter(s => s.pos < 3.8 && s.pos > 0)
  if (!up.length || !lo.length) return null
  const num = Number(up.map(s => s.c[1]).join('')), den = Number(lo.map(s => s.c[1]).join(''))
  return num > 0 && num <= 24 && [1, 2, 4, 8, 16].includes(den) ? num * 4 / den : null
}

function buildStems(p: PageData, heads: Head[], region: { x0: number; x1: number; y0: number; y1: number }, bars: Bar[]): Stem[] {
  const m = p.maps
  const cx0 = Math.max(0, Math.floor(region.x0 / 2)), cx1 = Math.min(m.w - 1, Math.ceil(region.x1 / 2))
  const cy0 = Math.max(0, Math.floor(region.y0 / 2)), cy1 = Math.min(m.h - 1, Math.ceil(region.y1 / 2))
  const segs: { x: number; y0: number; y1: number; v: number }[] = []
  for (let x = cx0; x <= cx1; x++) {
    if (bars.some(b => x * 2 > b.x0 - 3 && x * 2 < b.x1 + 3)) continue
    let start = -1, gap = 0, sum = 0
    for (let y = cy0; y <= cy1 + 1; y++) {
      const v = y > cy1 ? 0 : m.stem[y * m.w + x] / 255
      if (v > 0.4) { if (start < 0) { start = y; sum = 0 } gap = 0; sum += v }
      else if (start >= 0 && ++gap > 2) {
        const end = y - gap
        if (end - start > 7) segs.push({ x: x * 2 + 0.5, y0: start * 2, y1: end * 2 + 1, v: sum })
        start = -1; gap = 0
      }
    }
  }
  // 굵은 기둥이 여러 열에 걸치면 가장 센 열만 남긴다
  segs.sort((a, b) => b.v - a.v)
  const keep: typeof segs = []
  for (const s of segs) {
    const same = keep.find(k => Math.abs(k.x - s.x) < 5 && s.y0 < k.y1 && s.y1 > k.y0)
    if (same) { if (Math.abs(same.x - s.x) < 3) { same.y0 = Math.min(same.y0, s.y0); same.y1 = Math.max(same.y1, s.y1) } }
    else keep.push({ ...s })
  }
  const stems: Stem[] = keep.map(s => ({ x: s.x, y0: s.y0, y1: s.y1, heads: [], up: true, tip: 0, level: 0, group: -1 }))
  for (const h of heads) {
    if (h.c === 'whole') continue
    let best: Stem | null = null, bs = 1e9
    for (const s of stems) {
      const dx = s.x - h.x, ax = Math.abs(dx)
      if (ax < 0.2 * D || ax > 0.98 * D || h.y < s.y0 - 0.7 * D || h.y > s.y1 + 0.7 * D) continue
      const above = h.y - s.y0, below = s.y1 - h.y
      const usual = (dx > 0 && above > below) || (dx < 0 && below > above)
      const c = Math.abs(ax - 0.57 * D) / D + (usual ? 0 : 0.5)
      if (c < bs) { bs = c; best = s }
    }
    if (best) { h.stem = best; best.heads.push(h) }
  }
  const live = stems.filter(s => s.heads.length)
  for (const s of live) {
    const top = Math.min(...s.heads.map(h => h.y)), bot = Math.max(...s.heads.map(h => h.y))
    s.up = top - s.y0 >= s.y1 - bot
    s.tip = s.up ? s.y0 : s.y1
  }
  return live
}

/** x 위치에서 보 끝(tip)부터 머리 쪽으로 훑으며 겹친 보의 수를 센다 */
function countBeams(p: PageData, x: number, tip: number, dir: number, reach: number): number {
  let n = 0, run = 0, seen = 0
  const close = () => { if (run >= 0.26 * D) n += Math.max(1, Math.round((run / D - 0.5) / 0.75) + 1) }
  for (let d = -0.7 * D; d < Math.min(3.6 * D, reach); d += 0.5) {
    const y = tip + dir * d
    if (map(p.maps, p.maps.beam, x, y) > 0.35 && inkAt(p.ink, x, y) > 0.42) { run += 0.5; seen = 0 }
    else {
      close(); run = 0; seen += 0.5
      if (n && seen > 1.1 * D) break
    }
  }
  close()
  return n
}

function beamRuns(p: PageData, s: Stem, side: number): number {
  const dir = s.up ? 1 : -1
  const near = s.up ? Math.min(...s.heads.map(h => h.y)) : Math.max(...s.heads.map(h => h.y))
  const reach = Math.abs(near - s.tip) - 0.55 * D
  return Math.max(...[0.34, 0.5, 0.66].map(o => countBeams(p, s.x + side * o * D, s.tip, dir, reach)))
}

function levels(p: PageData, stems: Stem[], flags: Sym[]) {
  stems.sort((a, b) => a.x - b.x)
  let group = 0
  for (const s of stems) {
    if (s.heads.every(h => h.c === 'half')) continue
    const f = flags.filter(f => f.x > s.x - 0.35 * D && f.x < s.x + 1.3 * D && (s.up ? f.y > s.tip - 0.6 * D && f.y < s.tip + 2.6 * D : f.y < s.tip + 0.6 * D && f.y > s.tip - 2.6 * D))
      .sort((a, b) => b.p - a.p)[0]
    const l = beamRuns(p, s, -1), r = beamRuns(p, s, 1)
    if (f && !(l || r)) s.level = f.c.startsWith('flag8') ? 1 : f.c.startsWith('flag16') ? 2 : 3
    else s.level = Math.min(4, Math.max(l, r))
  }
  // 이웃한 기둥 끝 사이가 보로 이어지면 같은 묶음
  for (let i = 0; i < stems.length; i++) {
    const a = stems[i]
    if (!a.level) continue
    if (a.group < 0) a.group = group++
    for (let j = i + 1; j < stems.length && stems[j].x - a.x < 14 * D; j++) {
      const b = stems[j]
      if (!b.level || b.x - a.x < 0.5 * D) continue
      let ok = 0
      for (let k = 1; k < 8; k++) {
        const x = a.x + (b.x - a.x) * k / 8, y = a.tip + (b.tip - a.tip) * k / 8
        let v = 0
        for (let o = -0.6; o <= 0.61; o += 0.2) v = Math.max(v, map(p.maps, p.maps.beam, x, y + o * D))
        if (v > 0.4) ok++
      }
      if (ok >= 6) {
        b.group = a.group
        // 두 기둥 사이를 가로지르는 보의 수는 양쪽 모두에 적용된다
        if (a.up === b.up) {
          const c = [0.35, 0.5, 0.65].map(f => countBeams(p, a.x + (b.x - a.x) * f, a.tip + (b.tip - a.tip) * f, a.up ? 1 : -1, 2.6 * D)).sort()[1]
          a.level = Math.min(4, Math.max(a.level, c)); b.level = Math.min(4, Math.max(b.level, c))
        }
        break
      }
    }
  }
}

/** 두 음 사이에 납작한 활 모양 곡선(붙임줄)이 그려져 있는가: 포물선을 잉크에 맞춰 본다 */
function hasTie(p: PageData, st: Staff, x0: number, x1: number, y: number, part: 'all' | 'left' | 'right' = 'all'): boolean {
  if (x1 - x0 < 0.5 * D) return false
  const n = Math.max(8, Math.min(40, Math.round((x1 - x0) / 3)))
  const lines: number[] = []
  for (let i = 0; i <= n; i++) lines.push(lineY(st, 0, x0 + (x1 - x0) * i / n))
  for (const dir of [-1, 1]) for (let o = 0.15; o < 1.15; o += 0.1) for (let sag = 0.3; sag < 1.9; sag += 0.1) {
    let on = 0, free = 0, off = 0, sl = 0, faint = 0
    for (let i = 1; i < n; i++) {
      const t = part === 'left' ? i / n / 2 : part === 'right' ? 0.5 + i / n / 2 : i / n
      const x = x0 + (x1 - x0) * i / n, yy = y + dir * D * (o + sag * 4 * t * (1 - t))
      const k = (yy - lines[i]) / D
      if (k > -0.2 && k < 4.2 && Math.abs(k - Math.round(k)) < 0.17) continue
      free++
      if (Math.max(inkAt(p.ink, x, yy), inkAt(p.ink, x, yy - 1), inkAt(p.ink, x, yy + 1)) > 0.35) {
        // 덩어리(음표 머리, 보)가 아니라 가느다란 선이어야 한다
        if (Math.min(inkAt(p.ink, x, yy - 5), inkAt(p.ink, x, yy + 5)) < 0.45) on++
      } else off++
      if (map(p.maps, p.maps.slur, x, yy) > 0.12) sl++
      if (map(p.maps, p.maps.slur, x, yy) > 0.03) faint++
    }
    if (free > n * 0.45 && on / free > 0.9 && off <= Math.max(1, free * 0.07) && (sl / free > 0.3 || (x1 - x0 < 3 * D && off === 0 && free >= 4 && faint / free > 0.4))) return true
  }
  return false
}

export function assemble(pages: PageData[]): OmrScore {
  const raws: RawMeasure[] = []
  let nStaves = 1
  const st: State = { clef: [], key: [], time: null }
  for (const p of pages) for (const sys of groupSystems(p)) {
    nStaves = Math.max(nStaves, sys.length)
    readSystem(p, sys, st, raws)
  }
  linkTies(raws)
  return finish(raws, nStaves)
}

function readSystem(p: PageData, sys: Staff[], st: State, raws: RawMeasure[]) {
  const N = sys.length
  const top = lineY(sys[0], 0, sys[0].x0) - 9 * D, bottom = lineY(sys[N - 1], 4, sys[0].x0) + 9 * D
  const x0 = Math.min(...sys.map(s => s.x0)), x1 = Math.max(...sys.map(s => s.x1))
  const others = p.staves.filter(s => !sys.includes(s))
  const posOf = (s: Staff, x: number, y: number) => (lineY(s, 4, x) - y) / (D / 2)
  const dist = (s: Staff, x: number, y: number) => Math.max(0, lineY(s, 0, x) - y, y - lineY(s, 4, x))
  /** 덧줄이 실제로 그어져 있는 비율 */
  const ledger = (s: Staff, x: number, y: number) => {
    const pos = posOf(s, x, y)
    let n = 0, ok = 0
    for (let q = 10; q <= pos + 0.3; q += 2) { n++; if (tick(x, lineY(s, 4, x) - q * D / 2)) ok++ }
    for (let q = -2; q >= pos - 0.3; q -= 2) { n++; if (tick(x, lineY(s, 4, x) - q * D / 2)) ok++ }
    return n ? ok / n : 1
  }
  const tick = (x: number, y: number) => {
    let v = 0
    for (const sx of [-1, 1]) for (let dy = -1.5; dy <= 1.5; dy += 0.5) {
      let a = 0
      for (const dx of [0.72, 0.8, 0.88]) a += inkAt(p.ink, x + sx * dx * D, y + dy)
      v = Math.max(v, a / 3)
    }
    return v > 0.3
  }
  /** 높은음자리표 꼬리 아래의 작은 8 (테너·기타 악보) */
  const small8 = (t: Staff, x: number) => {
    const b = lineY(t, 4, x)
    let n = 0, on = 0
    for (let y = b + 1.75 * D; y < b + 2.7 * D; y++) for (let q = x - 0.45 * D; q < x + 0.45 * D; q++) { n++; if (inkAt(p.ink, q, y) > 0.4) on++ }
    return on / n > 0.25
  }
  const per: Placed[][] = sys.map(() => [])
  for (const s of p.syms) {
    if (s.x < x0 - D || s.x > x1 + D || s.y < top || s.y > bottom) continue
    const ds = sys.map(t => dist(t, s.x, s.y))
    let k = ds.indexOf(Math.min(...ds))
    if (others.some(o => dist(o, s.x, s.y) < ds[k])) continue
    if (isHead(s.c) && ds[k] > 0.7 * D) {
      const l = ledger(sys[k], s.x, s.y)
      for (const j of [k - 1, k + 1]) if (sys[j] && l < 0.99 && ds[j] < 5.5 * D && ledger(sys[j], s.x, s.y) > l) { k = j; break }
      if (ledger(sys[k], s.x, s.y) < 0.4) continue
    }
    // 플랫은 그림의 중심이 실제 음 자리보다 반 칸쯤 위에 있다
    const y = s.c === 'flat' || s.c === 'dflat' ? s.y + 0.52 * D : s.y
    if (s.c.endsWith('clef') && Math.abs(posOf(sys[k], s.x, y) - 4) > 3) continue
    per[k].push({ ...s, y, pos: posOf(sys[k], s.x, y), low: s.c === 'gclef' && (k < N - 2 || N === 1 || N === 4) /* 피아노 두 단은 제외 */ && small8(sys[k], s.x) })
  }
  per.forEach(l => l.sort((a, b) => a.x - b.x))

  let bars = findBars(p, sys)
  const firstSym = Math.min(...per.map(l => l.find(s => s.c.endsWith('clef'))?.x ?? 1e9), x0 + 3 * D)
  bars = bars.filter(b => b.x > firstSym)
  for (const b of bars) for (const l of per) {
    const side = (lo: number, hi: number) => l.filter(s => s.c === 'dot' && s.x > lo && s.x < hi && (Math.abs(s.pos - 3) < 0.7 || Math.abs(s.pos - 5) < 0.7))
    const L = side(b.x0 - 1.5 * D, b.x0), R = side(b.x1, b.x1 + 1.5 * D)
    if (L.length >= 2 && Math.abs(L[0].x - L[1].x) < 4) { b.dotsLeft = true; L.forEach(s => { s.c = '' }) }
    if (R.length >= 2 && Math.abs(R[0].x - R[1].x) < 4) { b.dotsRight = true; R.forEach(s => { s.c = '' }) }
  }

  // ── 시작 부분: 음자리표, 조표
  const isNote = (s: Placed) => isHead(s.c) || s.c === 'grace' || (s.c.startsWith('rest') && s.pos > -2 && s.pos < 10)
  const headZone = per.map((l, i) => {
    const c = l.find(s => s.c.endsWith('clef') && s.x < x0 + 7 * D)
    if (c) st.clef[i] = clefOf(c)
    else st.clef[i] ??= i === N - 1 && N > 1 ? 'f' : 'g'
    const a = c ? c.x + 0.8 * D : x0
    const b = l.find(s => s.x > a && (isNote(s) || s.c.startsWith('t')))?.x ?? x1
    return { a, b }
  })
  const adjacent = (l: Placed[], a: Placed) => l.some(h => isHead(h.c) && h.x > a.x && h.x - a.x < 2 * D && Math.abs(h.pos - a.pos) < 0.7)
  const keys = per.map((l, i) => readKey(l.filter(s => s.x > headZone[i].a && s.x < headZone[i].b && s.c in ACC && s.pos > -1 && s.pos < 10), st.clef[i]))
  // 피아노 두 단은 조표가 같다. 그 위의 다른 악기는 이조 악기일 수 있어 따로 읽는다
  const pair = (i: number) => N >= 2 && i >= N - 2 ? [N - 2, N - 1] : [i]
  per.forEach((_, i) => {
    st.key[i] ??= 0
    const got = pair(i).filter(j => !(keys[j].used.length === 1 && adjacent(per[j], keys[j].used[0]))).map(j => keys[j].key)
    if (got.length && !got.includes(st.key[i])) st.key[i] = got.sort((a, b) => Math.abs(b) - Math.abs(a))[0]
    else if (got.length && got.every(k => k === got[0])) st.key[i] = got[0]
  })
  keys.forEach((k, i) => { if (k.key === st.key[i]) k.used.forEach(a => { a.c = '' }) })

  // ── 마디
  const edges = [firstSym === 1e9 ? x0 : firstSym - 1, ...bars.map(b => b.x)]
  if (!bars.length || x1 - bars[bars.length - 1].x > 4 * D) edges.push(x1 + 2)
  const region = { x0, x1, y0: top, y1: bottom }
  const allHeads: Head[][] = per.map(l => l.filter(s => isHead(s.c)).map(s => ({ x: s.x, y: s.y, pos: Math.round(s.pos), c: s.c, acc: null, dots: 0, tiePrev: false, tieNext: false, midi: 0, stem: null })))
  const stems = buildStems(p, allHeads.flat(), region, bars)
  levels(p, stems, per.flat().filter(s => s.c.startsWith('flag')))

  for (let m = 0; m + 1 < edges.length; m++) {
    const a = edges[m], b = edges[m + 1]
    const inside = per.map(l => l.filter(s => s.x > a && s.x < b && s.c))
    if (!inside.some(l => l.some(s => isHead(s.c) || s.c.startsWith('rest')))) continue
    // 마디 앞의 조표 변경: 모든 단에 똑같이 있고 음표에 붙어 있지 않을 때만
    if (m > 0) {
      const ks = inside.map((l, i) => {
        const lead = l.filter(s => s.x < (l.find(isNote)?.x ?? b) && s.c in ACC)
        if (!lead.length || lead[0].x - a > 2.6 * D || lead.some(x => adjacent(l, x))) return null
        const nat = lead.filter(s => s.c === 'natural'), rest = lead.filter(s => s.c !== 'natural')
        const k = readKey(rest, clefAt(per[i], st.clef[i], lead[0].x))
        return k.used.length === rest.length && (nat.length || k.used.length) ? { key: k.key, all: lead } : null
      })
      ks.forEach((k, i) => {
        const o = pair(i).map(j => ks[j])
        if (k && o.every(q => q && q.key === k.key) && (N === 1 || o.length > 1 || ks.every(q => q))) { st.key[i] = k.key; k.all.forEach(s => { s.c = '' }) }
      })
    }
    const times = inside.map(l => { const n = l.find(isNote)?.x ?? b; return readTime(l.filter(s => s.x < n)) }).filter((t): t is number => t !== null)
    if (times.length * 2 >= N) st.time = times.sort((x, y) => times.filter(t => t === y).length - times.filter(t => t === x).length)[0]
    const bar = bars.find(q => q.x === b), prevBar = bars.find(q => q.x === a)
    const raw: RawMeasure = { staves: [], time: st.time, repeatStart: !!prevBar?.dotsRight, repeatEnd: !!bar?.dotsLeft, x1: b, lastOfSystem: b >= edges[edges.length - 1], page: p }
    inside.forEach((l, i) => raw.staves.push({ ...readStaffMeasure(l, allHeads[i].filter(h => h.x > a && h.x < b), i, per[i], st), line: sys[i] }))
    markTuplets(raw.staves.map(s => s.evs), inside.flat().filter(s => s.c.startsWith('tup')))
    raws.push(raw)
  }
  per.forEach((l, i) => { st.clef[i] = clefAt(l, st.clef[i], 1e9) })
}

function clefAt(l: Placed[], first: Clef, x: number): Clef {
  let c = first
  for (const s of l) if (s.x < x && s.c.endsWith('clef')) c = clefOf(s)
  return c
}

function readStaffMeasure(l: Placed[], heads: Head[], staff: number, all: Placed[], st: State) {
  const accs = l.filter(s => s.c in ACC)
  for (const a of accs) {
    const t = heads.filter(h => h.x - a.x > 0.7 * D && h.x - a.x < 4.8 * D && Math.abs(h.pos - a.pos) < 0.75).sort((x, y) => x.x - y.x)[0]
    if (t && t.acc === null) t.acc = ACC[a.c]
  }
  const dots = l.filter(s => s.c === 'dot')
  const dotCount = (x: number, y: number) => {
    const d = dots.filter(s => s.x - x > 0.72 * D && s.x - x < 2.3 * D && s.y - y < 0.33 * D && s.y - y > -0.75 * D)
    return Math.min(2, d.length ? 1 + d.filter(s => s.x > d[0].x + 3 && Math.abs(s.y - d[0].y) < 3).length : 0)
  }
  const local = new Map<number, number>()
  const key = st.key[staff]
  for (const h of heads.sort((a, b) => a.x - b.x)) {
    h.dots = dotCount(h.x, h.y)
    const dia = BASE[clefAt(all, st.clef[staff], h.x)] + h.pos
    const step = ((dia % 7) + 7) % 7
    if (h.acc !== null) local.set(dia, h.acc)
    const k = local.get(dia) ?? ((key > 0 && SHARPS.indexOf(step) < key) ? 1 : (key < 0 && FLATS.indexOf(step) < -key) ? -1 : 0)
    h.midi = (Math.floor(dia / 7) + 1) * 12 + STEP_SEMI[step] + k
  }
  const evs: Ev[] = []
  const done = new Set<Stem>()
  const add = (hs: Head[], s: Stem | null) => {
    const solid = hs.filter(h => h.c === 'black').length * 2 >= hs.length
    const base = hs[0].c === 'whole' && !s ? 4 : !solid ? 2 : 1 / 2 ** (s?.level ?? 0)
    const dt = Math.max(...hs.map(h => h.dots))
    // 2도 화음은 한 음이 기둥 반대쪽으로 밀린다 → 제자리에 있는 음의 x를 쓴다
    const own = s ? hs.filter(h => s.up ? h.x < s.x : h.x > s.x) : hs
    const xs = (own.length ? own : hs).map(h => h.x).sort((a, b) => a - b)
    const x = s ? xs[xs.length >> 1] : xs[0]
    const y = hs.reduce((q, h) => q + h.y, 0) / hs.length
    evs.push({ x, y, tip: s?.tip ?? y, dur: base * (dt === 2 ? 1.75 : dt ? 1.5 : 1), staff, dir: s ? (s.up ? 1 : -1) : 0, group: s?.group ?? -1, heads: hs.length, ref: hs, tup: 0, tg: 0, tc: 0, onset: 0, out: 0 })
  }
  const loose: Head[] = []
  for (const h of heads) {
    if (!h.stem) { loose.push(h); continue }
    if (done.has(h.stem)) continue
    done.add(h.stem)
    // 다른 단의 음과 기둥을 함께 쓰는 경우 이 단의 음만 여기서 다룬다
    add(h.stem.heads.filter(q => heads.includes(q)), h.stem)
  }
  while (loose.length) {
    const h = loose.shift()!
    const same = loose.filter(q => Math.abs(q.x - h.x) < 1.6 * D && (q.c === 'black') === (h.c === 'black'))
    same.forEach(q => loose.splice(loose.indexOf(q), 1))
    add([h, ...same], null)
  }
  let full = false
  for (const s of l) {
    if (!s.c.startsWith('rest') || s.p < 0.4) continue
    const n = Number(s.c.slice(4))
    if (n === 1) { full = true; continue }
    if (s.pos < -5 || s.pos > 13) continue
    const dt = dotCount(s.x, s.y + (n >= 8 ? 0.2 * D : 0))
    evs.push({ x: s.x, y: s.y, tip: s.y, dur: (4 / n) * (dt ? 1.5 : 1), staff, dir: 0, group: -1, heads: 0, ref: null, tup: 0, tg: 0, tc: 0, onset: 0, out: 0 })
  }
  evs.sort((a, b) => a.x - b.x)
  return { evs, full, heads }
}

/** 잇단음 숫자와 그 숫자가 덮는 음표 묶음을 짝짓고, 보 묶음 안에서도 셋잇단 후보를 따로 떼어 둔다 */
function markTuplets(staves: Ev[][], tups: Placed[]) {
  let id = 1000
  for (const t of tups) {
    const k = t.c === 'tup3' ? 3 : 6
    let best: Ev[] | null = null, bc = 1.3
    for (const evs of staves) for (let i = 0; i < evs.length; i++) for (let n = 2; n <= k + 1 && i + n <= evs.length; n++) for (const g of new Set([-9, ...evs.slice(i, i + n).map(e => e.group)])) {
      const w = g === -9 ? evs.slice(i, i + n) : evs.filter(e => e.group === g).slice(0)
      const q = g === -9 ? w : w.slice(Math.max(0, w.indexOf(evs[i])), Math.max(0, w.indexOf(evs[i])) + n)
      if (q.length !== n || q.some(e => e.tup === 2)) continue
      const u = q.reduce((s, e) => s + e.dur, 0) / k
      const whole = Math.abs(Math.log2(u) - Math.round(Math.log2(u))) < 1e-6 && u <= 1
      const mix = new Set(q.map(e => e.group)).size > 1
      const c = Math.abs((q[0].x + q[n - 1].x) / 2 - t.x) / D * 0.7 + (whole ? 0 : 0.8) + (mix ? 0.3 : 0) + (n === k ? 0 : 0.15) + Math.max(0, Math.min(...q.map(e => Math.min(Math.abs(e.y - t.y), Math.abs(e.tip - t.y)))) / D - 1) * 0.15
      if (c < bc) { bc = c; best = q }
    }
    if (best) { id++; for (const e of best) { e.tup = 2; e.tg = id } }
  }
  for (const evs of staves) for (const g of new Set(evs.map(e => e.group))) {
    if (g < 0) continue
    const q = evs.filter(e => e.group === g && !e.tup)
    for (let i = 0; i < q.length;) {
      let j = i
      while (j < q.length && q[j].dur === q[i].dur) j++
      const run = q.slice(i, j), whole = run.length === evs.filter(e => e.group === g).length
      id++
      if (whole) run.forEach(e => { e.tg = id; e.tc = run.length === 3 || run.length === 6 ? 0.5 : run.length % 3 ? 1.5 : 0.7 })
      else if (run.length === 3 || run.length === 6) run.forEach(e => { e.tg = id; e.tc = 0.6 })
      i = j
    }
    // 섞인 길이의 묶음: 합이 셋으로 나뉘면 통째로 셋잇단일 수도 있다 (8분+16분 등)
    const rest = q.filter(e => !e.tg)
    if (rest.length) {
      id++
      const u = rest.reduce((s, e) => s + e.dur, 0) / 3
      const ok = Math.abs(Math.log2(u) - Math.round(Math.log2(u))) < 1e-6
      rest.forEach(e => { e.tg = id; e.tc = ok ? 0.7 : 1.5 })
    }
  }
}

function linkTies(raws: RawMeasure[]) {
  const n = Math.max(0, ...raws.map(r => r.staves.length))
  for (let s = 0; s < n; s++) {
    const seq: { h: Head; m: number }[] = []
    const stf = (m: number) => raws[m].staves[s].line
    raws.forEach((r, m) => r.staves[s]?.heads.forEach(h => seq.push({ h, m })))
    seq.forEach(({ h, m }, i) => {
      for (let j = i + 1; j < seq.length && seq[j].m <= m + 1; j++) {
        const b = seq[j].h
        if (b.pos !== h.pos || (seq[j].m === m && b.x - h.x < 1.3 * D)) continue
        const r = raws[m]
        const gap = Math.min(0.75 * D, (b.x - h.x) * 0.28)
        const wrap = r.lastOfSystem && seq[j].m === m + 1
        const ok = wrap ? hasTie(r.page, stf(m), h.x + 0.8 * D, r.x1 - 0.3 * D, h.y, 'left') && hasTie(raws[m + 1].page, stf(m + 1), b.x - 2 * D, b.x - 0.7 * D, b.y, 'right')
          : hasTie(r.page, stf(m), h.x + gap, b.x - gap, (h.y + b.y) / 2)
        if (ok && (b.acc === null || b.midi === h.midi)) { h.tieNext = true; b.tiePrev = true; b.midi = h.midi }
        break
      }
    })
    // 똑같은 화음끼리 한 음이라도 이어져 있으면 화음 전체가 이어진 것이다
    const chords = raws.flatMap(r => r.staves[s]?.evs.filter(e => e.heads > 1).map(e => e.ref as Head[]) ?? [])
    for (let i = 0; i + 1 < chords.length; i++) {
      const a = chords[i], b = chords[i + 1]
      const same = a.length === b.length && a.every(h => b.some(q => q.pos === h.pos))
      if (same && a.some(h => h.tieNext) && b.some(h => h.tiePrev)) { a.forEach(h => { h.tieNext = true }); b.forEach(h => { h.tiePrev = true; h.midi = a.find(q => q.pos === h.pos)!.midi }) }
    }
  }
}

function finish(raws: RawMeasure[], staves: number): OmrScore {
  // 박자표를 못 찾은 앞부분은 가장 흔한 마디 길이로 추정한다
  let fallback = 4
  if (raws.some(r => r.time === null)) {
    const c = new Map<number, number>()
    for (const r of raws) { const e = solveMeasure(r.staves.map(s => s.evs), null, false).len; c.set(e, (c.get(e) ?? 0) + 1) }
    fallback = [...c].sort((a, b) => b[1] - a[1])[0]?.[0] || 4
  }
  const measures: OmrMeasure[] = []
  const open = new Map<string, OmrNote & { abs: number }>()
  let abs = 0
  raws.forEach((r, i) => {
    const M = r.time ?? fallback
    const loose = i === 0 || i === raws.length - 1 || r.repeatStart || r.repeatEnd || !!raws[i - 1]?.repeatEnd
    const { len, cost } = solveMeasure(r.staves.map(s => s.evs), M, loose)
    const notes: OmrNote[] = []
    r.staves.forEach((s, si) => {
      for (const e of s.evs) for (const h of (e.ref as Head[] | null) ?? []) {
        const key = `${si}:${h.midi}`
        const prev = open.get(key)
        const at = abs + e.onset
        if (h.tiePrev && prev && at - (prev.abs + prev.dur) < 0.26 && at >= prev.abs) prev.dur = at + e.out - prev.abs
        else {
          const n = { midi: h.midi, onset: e.onset, dur: e.out, staff: si, abs: at }
          notes.push(n); open.set(key, n)
        }
      }
    })
    measures.push({ len, staves: r.staves.length, notes, doubtful: cost > 1.5, repeatStart: r.repeatStart, repeatEnd: r.repeatEnd })
    abs += len
  })
  return { measures, staves }
}
