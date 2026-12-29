import { describe, expect, it } from 'vitest'
import { buildClassifier } from './gestureModel'
import { classifyByRules, GestureTracker, HOLD_MS, type Point, toFeatures } from './gestures'
import { PointFilter } from './oneEuro'
import { cropTo, Strokes } from './strokes'

/** A simple upright hand. Folded fingertips curl back towards the palm. */
function hand(up: { index?: boolean; middle?: boolean; ring?: boolean; little?: boolean; thumbUp?: boolean }): Point[] {
  const p: Point[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }))
  p[0] = { x: 0.5, y: 0.9 }
  p[1] = { x: 0.44, y: 0.85 }
  p[2] = { x: 0.4, y: 0.78 }
  p[3] = up.thumbUp ? { x: 0.39, y: 0.6 } : { x: 0.42, y: 0.74 }
  p[4] = up.thumbUp ? { x: 0.39, y: 0.5 } : { x: 0.46, y: 0.72 }
  const fingers = [up.index, up.middle, up.ring, up.little]
  fingers.forEach((isUp, f) => {
    const x = 0.44 + f * 0.04
    const base = 5 + f * 4
    const ys = isUp ? [0.7, 0.6, 0.53, 0.47] : [0.7, 0.64, 0.7, 0.74]
    ys.forEach((y, j) => (p[base + j] = { x, y }))
  })
  return p
}

describe('gesture rules', () => {
  it.each([
    ['draw', { index: true }],
    ['move', { index: true, middle: true }],
    ['clear', { index: true, middle: true, ring: true, little: true }],
    ['solve', { thumbUp: true }],
    ['none', {}],
    ['none', { index: true, middle: true, ring: true }],
  ] as const)('reads %s', (name, fingers) => {
    expect(classifyByRules(hand(fingers))).toBe(name)
  })
})

describe('features', () => {
  it('ignore position, size and which hand it is', () => {
    const base = hand({ index: true })
    const moved = base.map((p) => ({ x: p.x * 0.5 + 0.2, y: p.y * 0.5 + 0.1 }))
    const mirrored = base.map((p) => ({ x: 1 - p.x, y: p.y }))
    const expected = toFeatures(base, false)
    expect(expected).toHaveLength(42)
    toFeatures(moved, false).forEach((v, i) => expect(v).toBeCloseTo(expected[i]))
    toFeatures(mirrored, true).forEach((v, i) => expect(v).toBeCloseTo(expected[i]))
  })
})

describe('gesture tracker', () => {
  it('ignores a one-frame flicker', () => {
    const t = new GestureTracker()
    for (let i = 0; i < 3; i++) t.update('draw', i * 33)
    expect(t.update('clear', 132).gesture).toBe('draw')
    expect(t.update('draw', 165).gesture).toBe('draw')
  })

  it('fires once per hold', () => {
    const t = new GestureTracker()
    const fired: number[] = []
    for (let now = 0; now < HOLD_MS * 3; now += 33) if (t.update('solve', now).fire) fired.push(now)
    expect(fired).toHaveLength(1)
    expect(fired[0]).toBeGreaterThanOrEqual(HOLD_MS)
  })
})

it('smooths a shaky finger', () => {
  const f = new PointFilter()
  const out = Array.from({ length: 60 }, (_, i) => f.next({ x: 0.5 + (i % 2 ? 0.005 : -0.005), y: 0.5 }, i * 33).x).slice(20)
  expect(Math.max(...out) - Math.min(...out)).toBeLessThan(0.006)
})

describe('strokes', () => {
  it('starts a new stroke after the pen lifts, and undoes it', () => {
    const s = new Strokes()
    s.add({ x: 0.1, y: 0.1 })
    s.add({ x: 0.2, y: 0.1 })
    s.lift()
    s.add({ x: 0.5, y: 0.5 })
    expect(s.list.map((x) => x.length)).toEqual([2, 1])
    s.undo()
    expect(s.list).toHaveLength(1)
  })

  it('crops without stretching', () => {
    const { width, height } = cropTo([[{ x: 0.25, y: 0.25 }, { x: 0.5, y: 0.5 }]], 2)
    expect((width - 96) / (height - 96)).toBeCloseTo(2, 1)
  })
})

it('rebuilds a saved network in TensorFlow.js', async () => {
  const model = await buildClassifier({
    labels: ['draw', 'move'],
    unseen_person_accuracy: null,
    layers: [{ units: 2, activation: 'softmax', kernel: [[5, -5], [0, 0]], bias: [0, 0] }],
  })
  expect(model.classify([1, 0])).toBe('draw')
  expect(model.classify([-1, 0])).toBe('move')
  expect(model.classify([0, 0])).toBe('none') // not confident enough
})
