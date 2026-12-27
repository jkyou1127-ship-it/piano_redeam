/** 한 마디 안의 음표·쉼표에 시작 시각을 붙인다 (빔 탐색) */

export interface Ev {
  x: number
  y: number
  tip: number
  /** 기보된 길이(4분음표=1) */
  dur: number
  staff: number
  /** 기둥 방향 1=위 -1=아래 0=없음 */
  dir: number
  /** 보로 묶인 그룹 */
  group: number
  heads: number
  ref: unknown
  /** 0=표시 없음 2=잇단음 숫자와 짝지어짐 */
  tup: number
  /** 함께 잇단음이 되는 묶음 번호(0=없음)와, 숫자 없이 잇단음으로 볼 때의 비용 */
  tg: number
  tc: number
  onset: number
  /** 해석된 길이 */
  out: number
}

interface Open { end: number; dir: number; staff: number; rest: boolean }
interface St { t: number; cost: number; open: Open[]; fac: Map<number, number>; asg: { on: number; d: number }[]; last: number[] }

const EPS = 1e-3
const near = (a: number, b: number) => Math.abs(a - b) < EPS
const D = 12
const BEAM = 60

export function solveMeasure(staves: Ev[][], M: number | null, loose: boolean): { len: number; cost: number } {
  const all = staves.flat().sort((a, b) => a.x - b.x)
  if (!all.length) return { len: M ?? 4, cost: 0 }
  // 같은 세로줄(동시에 시작) 묶기
  const cols: Ev[][] = []
  for (const e of all) {
    const c = cols[cols.length - 1]
    const x = c ? c.reduce((s, q) => s + q.x, 0) / c.length : 0
    const clash = c?.some(q => q.staff === e.staff && (q.group >= 0 && q.group === e.group))
    const cross = c?.some(q => q.staff === e.staff && q.dir * e.dir === -1)
    if (c && !clash && e.x - x < (cross ? 1.3 : 0.62) * D) c.push(e)
    else cols.push([e])
  }
  let r = search(cols, staves.length, M, loose, false)
  if (r.cost > 0.3) { const q = search(cols, staves.length, M, loose, true); if (q.cost < r.cost - 0.05) r = q }
  let i = 0
  for (const c of cols) for (const e of c) { const a = r.asg[i++]; e.onset = a.on; e.out = a.d }
  const ends = r.open.map(o => o.end)
  const end = Math.max(...ends, 0)
  return { len: M === null || (loose && end < M - EPS && end > 0) ? round(end) : M, cost: r.cost }
}
const round = (v: number) => Math.round(v * 48) / 48

function search(cols: Ev[][], nStaves: number, M: number | null, loose: boolean, fix: boolean): St {
  let states: St[] = [{ t: 0, cost: 0, open: [], fac: new Map(), asg: [], last: [] }]
  cols.forEach((col, ci) => {
    const next: St[] = []
    for (const s of states) {
      const times = new Set<number>()
      if (ci === 0) times.add(0)
      else {
        const ends = [...new Set(s.open.map(o => round(o.end)))].filter(e => e > s.t + EPS).sort((a, b) => a - b)
        ends.slice(0, 3).forEach(e => times.add(e))
        if (!ends.length) times.add(round(s.t + 0.25))
      }
      const guess = fix && ci > 0 ? round(s.t + Math.min(...cols[ci - 1].map(e => e.dur))) : -1
      const guesses = fix && ci > 0 ? [guess, round(s.t + 0.5), round(s.t + 0.25), round(s.t + 1)].filter(t => !times.has(t)) : []
      guesses.forEach(t => times.add(t))
      // 마지막 세로줄은 마디 끝에 맞춰 끝나는 편이 자연스럽다 (앞의 쉼표를 놓친 경우)
      const tail = fix && M !== null && ci === cols.length - 1 && ci > 0 ? round(M - Math.max(...col.map(e => e.dur))) : -1
      const late = tail > s.t && !times.has(tail)
      if (late) times.add(tail)
      // 겹침을 피해 살짝 밀려 그려진 음은 앞 세로줄과 동시일 수 있다
      const near0 = ci > 0 && Math.min(...col.map(e => e.x)) - Math.max(...cols[ci - 1].map(e => e.x)) < 1.75 * D
      if (near0) times.add(s.t)
      for (const t of times) {
        const same = near0 && t === s.t
        if (same && col.some(e => cols[ci - 1].some(q => q.staff === e.staff && (q.dir === e.dir || (q.group >= 0 && q.group === e.group))))) continue
        let part: St[] = [{ ...s, t, cost: s.cost + (same ? 0.25 : 0) + (late && t === tail ? 0.25 : guesses.includes(t) ? 0.5 : 0) + (M !== null && t >= M - EPS ? 2 : 0), open: s.open }]
        for (const e of col) {
          const grown: St[] = []
          for (const q of part) for (const [d, c, f] of options(e, q, fix)) {
            // 끝나는 성부를 이어받는다: 같은 단·같은 방향이면 가장 자연스럽다
            let bi = -1, bc = t < EPS ? 0 : 1.1
            q.open.forEach((o, i) => {
              if (!near(o.end, t)) return
              const k = (o.staff === e.staff ? 0 : 0.9) + (o.dir && e.dir && o.dir !== e.dir ? 0.12 : 0)
              if (k < bc) { bc = k; bi = i }
            })
            const overlap = q.open.some((o, i) => i !== bi && o.staff === e.staff && o.dir && o.dir === e.dir && o.end > t + EPS && !o.rest) ? 1 : 0
            const over = M !== null && t + d > M + EPS ? 1.6 : 0
            const open = q.open.filter((_, i) => i !== bi)
            open.push({ end: t + d, dir: e.dir, staff: e.staff, rest: e.heads === 0 })
            grown.push({ ...q, open, cost: q.cost + bc + overlap + over + c, fac: f, asg: [...q.asg, { on: t, d }] })
          }
          grown.sort((a, b) => a.cost - b.cost)
          part = grown.slice(0, 16)
        }
        for (const q of part) {
          // 이어받지 못한 채 지나간 성부 = 숨은 쉼표이거나 인식 오류
          let c = 0
          const open = q.open.filter(o => { if (o.end < t - EPS) { c += o.rest ? 0.15 : 0.55; return false } return true })
          next.push({ ...q, open, cost: q.cost + c })
        }
      }
    }
    const seen = new Set<string>()
    states = next.sort((a, b) => a.cost - b.cost).filter(s => {
      const k = `${s.t.toFixed(3)}|${s.open.map(o => `${o.staff}${o.dir}${o.end.toFixed(3)}`).sort()}|${[...s.fac]}`
      return seen.has(k) ? false : (seen.add(k), true)
    }).slice(0, BEAM)
  })
  const xs = cols.map(c => c.reduce((q, e) => q + e.x, 0) / c.length)
  for (const s of states) {
    s.cost += spacing(cols, xs, s)
    const mx = Math.max(...s.open.map(o => o.end))
    if (M !== null && mx < M - EPS) s.cost += loose ? 0.1 : 1.2
    for (let k = 0; k < nStaves; k++) {
      const e = s.open.filter(o => o.staff === k)
      const goal = mx
      for (const o of e) if (o.end < goal - EPS) s.cost += e.some(q => near(q.end, goal)) ? 0.35 : 0.8
    }
  }
  states.sort((a, b) => a.cost - b.cost)
  return states[0]
}

/** 음표 간격은 길이에 따라 늘어난다. 간격과 해석이 어긋날수록 비용이 커진다 */
function spacing(cols: Ev[][], xs: number[], s: St): number {
  const p: [number, number][] = []
  let k = 0, prev = 0
  cols.forEach((c, i) => {
    const t = s.asg[k].on
    k += c.length
    if (i && t > prev + EPS) p.push([Math.log2(t - prev), Math.log2(Math.max(4, xs[i] - xs[i - 1]))])
    prev = t
  })
  if (p.length < 3) return 0
  const off = p.map(([a, b]) => b - 0.55 * a).sort((a, b) => a - b)
  const mid = off[off.length >> 1]
  return 0.35 * off.reduce((q, v) => q + Math.min(1, Math.max(0, Math.abs(v - mid) - 0.25)), 0)
}

/** 가능한 길이와 비용. fix이면 흔한 인식 실수(점, 꼬리, 잇단음 누락)를 비용을 물고 고쳐 본다 */
function options(e: Ev, s: St, fix: boolean): [number, number, Map<number, number>][] {
  const { fac } = s
  if (e.tg) {
    const f = fac.get(e.tg)
    if (f !== undefined) {
      const o: [number, number, Map<number, number>][] = [[e.dur * f, 0, fac]]
      if (fix && f === 1) o.push([e.dur * 1.5, 1.1, fac], [e.dur / 2, 1.3, fac], [e.dur * 2, 1.4, fac])
      return o
    }
    const w = (v: number) => new Map(fac).set(e.tg, v)
    if (e.tup === 2) return [[e.dur * 2 / 3, 0, w(2 / 3)], [e.dur, 0.7, w(1)]]
    const o: [number, number, Map<number, number>][] = [[e.dur, 0, w(1)], [e.dur * 2 / 3, e.tc, w(2 / 3)]]
    if (fix) o.push([e.dur * 1.5, 1.1, w(1)], [e.dur / 2, 1.3, w(1)], [e.dur * 2, 1.4, w(1)])
    return o
  }
  const o: [number, number, Map<number, number>][] = [[e.dur, 0, fac]]
  if (fix) {
    o.push([e.dur * 1.5, 1.0, fac], [e.dur / 2, 1.1, fac], [e.dur * 2, 1.2, fac])
    o.push([e.dur * 2 / 3, 0.9, fac])
  }
  return o
}
