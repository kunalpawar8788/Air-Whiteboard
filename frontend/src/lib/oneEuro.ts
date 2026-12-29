import type { Point } from './gestures'

const alpha = (cutoff: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt))

/** One Euro filter: smooths hard when the finger is slow and lightly when it is fast. */
class OneEuro {
  private value: number | null = null
  private speed = 0
  private time = 0
  constructor(private minCutoff: number, private beta: number) {}

  next(raw: number, now: number): number {
    if (this.value === null) {
      this.value = raw
      this.time = now
      return raw
    }
    const dt = Math.max(0.001, (now - this.time) / 1000)
    this.time = now
    this.speed += alpha(1, dt) * ((raw - this.value) / dt - this.speed)
    this.value += alpha(this.minCutoff + this.beta * Math.abs(this.speed), dt) * (raw - this.value)
    return this.value
  }
}

export class PointFilter {
  private x = new OneEuro(1.5, 6)
  private y = new OneEuro(1.5, 6)
  next(p: Point, now: number): Point {
    return { x: this.x.next(p.x, now), y: this.y.next(p.y, now) }
  }
}
