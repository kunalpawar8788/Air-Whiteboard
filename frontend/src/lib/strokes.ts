import type { Point } from './gestures'

export type Stroke = Point[]

/** Strokes in board units: x and y both run from 0 to 1. */
export class Strokes {
  list: Stroke[] = []
  private open = false

  add(p: Point) {
    if (!this.open) {
      this.list.push([p])
      this.open = true
      return
    }
    const stroke = this.list[this.list.length - 1]
    const last = stroke[stroke.length - 1]
    if (Math.hypot(p.x - last.x, p.y - last.y) > 0.002) stroke.push(p)
  }

  lift() {
    this.open = false
  }

  undo() {
    this.list.pop()
    this.open = false
  }

  clear() {
    this.list = []
    this.open = false
  }

  get isEmpty() {
    return this.list.length === 0
  }
}

/** Draw smooth curves through the midpoints of each stroke. */
export function paint(ctx: CanvasRenderingContext2D, strokes: Stroke[], map: (p: Point) => Point) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const stroke of strokes) {
    const pts = stroke.map(map)
    ctx.beginPath()
    ctx.moveTo(pts[0].x, pts[0].y)
    if (pts.length === 1) ctx.lineTo(pts[0].x + 0.1, pts[0].y)
    for (let i = 1; i < pts.length - 1; i++) {
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) / 2, (pts[i].y + pts[i + 1].y) / 2)
    }
    if (pts.length > 1) ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y)
    ctx.stroke()
  }
}

/** Where the drawing sits in a cropped picture, with its shape kept. */
export function cropTo(strokes: Stroke[], aspect: number, longest = 1024) {
  const pts = strokes.flat()
  const xs = pts.map((p) => p.x * aspect)
  const ys = pts.map((p) => p.y)
  const [left, top] = [Math.min(...xs), Math.min(...ys)]
  const [w, h] = [Math.max(...xs) - left, Math.max(...ys) - top]
  const scale = Math.min(longest / Math.max(w, h, 0.05), 1600)
  const pad = 48
  return {
    width: Math.round(w * scale) + pad * 2,
    height: Math.round(h * scale) + pad * 2,
    map: (p: Point): Point => ({ x: (p.x * aspect - left) * scale + pad, y: (p.y - top) * scale + pad }),
  }
}

/** Black on white and cropped, because that is easiest for a vision model to read. */
export function toPng(strokes: Stroke[], aspect: number): string {
  const { width, height, map } = cropTo(strokes, aspect)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = '#000'
  ctx.lineWidth = 11
  paint(ctx, strokes, map)
  return canvas.toDataURL('image/png')
}
