export type Point = { x: number; y: number }

export const GESTURES = ['draw', 'move', 'clear', 'solve', 'none'] as const
export type Gesture = (typeof GESTURES)[number]

const WRIST = 0
const MIDDLE_KNUCKLE = 9
export const INDEX_TIP = 8

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** MediaPipe scales x by width and y by height. This makes both the same unit. */
export function squareUp(landmarks: Point[], aspect: number): Point[] {
  return landmarks.map((p) => ({ x: p.x * aspect, y: p.y }))
}

/**
 * 42 numbers that describe the hand's shape: wrist at the origin, palm length 1,
 * left hands mirrored. Where the hand is and how far away it is do not matter.
 * The trained model uses these, so changing them means recording samples again.
 */
export function toFeatures(square: Point[], isLeft: boolean): number[] {
  const wrist = square[WRIST]
  const size = distance(wrist, square[MIDDLE_KNUCKLE]) || 1
  const flip = isLeft ? -1 : 1
  return square.flatMap((p) => [(flip * (p.x - wrist.x)) / size, (p.y - wrist.y) / size])
}

/** Finger-position rules. Used until a trained model is added. */
export function classifyByRules(hand: Point[]): Gesture {
  const wrist = hand[WRIST]
  const size = distance(wrist, hand[MIDDLE_KNUCKLE]) || 1
  const extended = (tip: number) => distance(hand[tip], wrist) > distance(hand[tip - 2], wrist) * 1.15
  const [index, middle, ring, little] = [8, 12, 16, 20].map(extended)

  if (index && middle && ring && little) return 'clear'
  if (index && middle && !ring && !little) return 'move'
  if (index && !middle && !ring && !little) return 'draw'
  if (!index && !middle && !ring && !little) {
    const thumbTip = hand[4]
    const isUp = thumbTip.y < hand[2].y - 0.3 * size && thumbTip.y < hand[5].y - 0.2 * size
    return isUp ? 'solve' : 'none'
  }
  return 'none'
}

export const HOLD_MS = 1000
const FRAMES_TO_SWITCH = 3

/** Ignores one-frame flickers, and makes clear and solve need a steady hold. */
export class GestureTracker {
  current: Gesture = 'none'
  private candidate: Gesture = 'none'
  private count = 0
  private since = 0
  private fired = false

  update(raw: Gesture, now: number): { gesture: Gesture; progress: number; fire: 'clear' | 'solve' | null } {
    this.count = raw === this.candidate ? this.count + 1 : 1
    this.candidate = raw
    if (raw !== this.current && this.count >= FRAMES_TO_SWITCH) {
      this.current = raw
      this.since = now
      this.fired = false
    }
    const gesture = this.current
    if (gesture !== 'clear' && gesture !== 'solve') return { gesture, progress: 0, fire: null }
    if (this.fired) return { gesture, progress: 0, fire: null }
    const progress = Math.min(1, (now - this.since) / HOLD_MS)
    if (progress < 1) return { gesture, progress, fire: null }
    this.fired = true
    return { gesture, progress: 0, fire: gesture }
  }
}
