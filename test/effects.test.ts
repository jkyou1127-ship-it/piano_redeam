import { describe, expect, it } from 'vitest'
import { Effects } from '../src/game/effects'
import { THEMES, themeOf } from '../src/game/themes'

const g = new Proxy({}, { get: () => () => {}, set: () => true }) as CanvasRenderingContext2D

describe('테마와 모션', () => {
  it('테마 이름이 겹치지 않고, 모르는 테마는 기본으로', () => {
    expect(new Set(THEMES.map(t => t.id)).size).toBe(THEMES.length)
    expect(themeOf('없는것')).toBe(THEMES[0])
  })
  it('색은 투명도를 덧붙일 수 있는 #rrggbb', () => {
    for (const t of THEMES) for (const c of [t.right, t.left, t.line, ...t.extra, ...t.flame, ...t.ambient.colors]) expect(c).toMatch(/^#[0-9a-f]{6}$/)
  })
  it('연타해도 개수가 제한되고 시간이 지나면 모두 사라진다', () => {
    const fx = new Effects(g, THEMES[0])
    for (let i = 0; i < 2000; i++) { fx.hit('full', 60, 100, 300, 20, '#ff0000', 1); fx.step(1 / 60); fx.draw(1 / 60) }
    expect(fx.ribbons.length).toBeLessThanOrEqual(56)
    expect(fx.particles.length).toBeLessThanOrEqual(260)
    for (let i = 0; i < 200; i++) { fx.step(1 / 60); fx.draw(1 / 60) }
    expect([fx.ribbons.length, fx.particles.length]).toEqual([0, 0])
    expect(Math.max(...fx.spikes)).toBeLessThan(0.01)
  })
  it('끔이면 아무것도 생기지 않고, 느린 기기에서는 줄어든다', () => {
    const fx = new Effects(g, THEMES[0])
    fx.hit('off', 60, 0, 0, 20, '#ff0000', 1)
    expect(fx.ribbons.length + fx.particles.length).toBe(0)
    for (let i = 0; i < 300; i++) fx.step(1 / 25)
    expect(fx.quality).toBeLessThan(0.5)
  })
})
