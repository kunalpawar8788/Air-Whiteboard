import { type PointerEvent, type RefObject, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { type Classifier, loadClassifier } from '../lib/gestureModel'
import { classifyByRules, type Gesture, GestureTracker, INDEX_TIP, type Point, squareUp, toFeatures } from '../lib/gestures'
import { PointFilter } from '../lib/oneEuro'
import { paint, Strokes, toPng } from '../lib/strokes'
import { type Hand, useHandTracker } from '../lib/useHandTracker'

export type BoardHandle = { png: () => string | null }

const LABELS: Record<Gesture, string> = {
  draw: 'Drawing',
  move: 'Moving, pen up',
  clear: 'Hold to clear',
  solve: 'Hold to solve',
  none: 'Raise one finger to draw',
}
const GUIDE = [
  ['☝️', 'One finger', 'draw'],
  ['✌️', 'Two fingers', 'move'],
  ['🖐️', 'Open palm, hold', 'clear'],
  ['👍', 'Thumbs up, hold', 'solve'],
] as const

type Props = { ref: RefObject<BoardHandle | null>; busy: boolean; onSolve: () => void; onChange: () => void }

export function Board({ ref, busy, onSolve, onChange }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const strokes = useRef(new Strokes())
  const tracker = useRef(new GestureTracker())
  const filter = useRef(new PointFilter())
  const classifier = useRef<Classifier | null>(null)
  const cursor = useRef<Point | null>(null)
  const pointer = useRef<number | null>(null)

  const [gesture, setGesture] = useState<Gesture | null>(null)
  const [progress, setProgress] = useState(0)
  const [empty, setEmpty] = useState(true)
  const [trained, setTrained] = useState<{ accuracy: number | null } | null>(null)

  const render = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const { clientWidth: w, clientHeight: h } = canvas
    const ratio = window.devicePixelRatio || 1
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio)
      canvas.height = Math.round(h * ratio)
    }
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.strokeStyle = '#ffd966'
    ctx.lineWidth = Math.max(4, w * 0.008)
    paint(ctx, strokes.current.list, (p) => ({ x: p.x * w, y: p.y * h }))
    if (cursor.current) {
      ctx.beginPath()
      ctx.arc(cursor.current.x * w, cursor.current.y * h, Math.max(7, w * 0.011), 0, Math.PI * 2)
      ctx.lineWidth = 3
      ctx.strokeStyle = '#fff'
      if (tracker.current.current === 'draw') {
        ctx.fillStyle = '#ffd966'
        ctx.fill()
      }
      ctx.stroke()
    }
  }, [])

  const changed = useCallback(() => {
    setEmpty(strokes.current.isEmpty)
    onChange()
    render()
  }, [onChange, render])

  const clear = useCallback(() => {
    strokes.current.clear()
    changed()
  }, [changed])

  const aspectRef = useRef(16 / 9)
  const onFrame = (hand: Hand | null, now: number) => {
    let raw: Gesture = 'none'
    if (hand) {
      const square = squareUp(hand.landmarks, aspectRef.current)
      raw = classifier.current ? classifier.current.classify(toFeatures(square, hand.isLeft)) : classifyByRules(square)
      const tip = hand.landmarks[INDEX_TIP]
      cursor.current = filter.current.next({ x: 1 - tip.x, y: tip.y }, now) // mirrored, like the video
    } else {
      cursor.current = null
      filter.current = new PointFilter()
    }
    const state = tracker.current.update(raw, now)
    if (pointer.current === null) {
      if (state.gesture === 'draw' && raw === 'draw' && cursor.current && !busy) {
        const wasEmpty = strokes.current.isEmpty
        strokes.current.add(cursor.current)
        if (wasEmpty) setEmpty(false)
        onChange()
      } else if (state.gesture !== 'draw' || !hand) {
        strokes.current.lift()
      }
    }
    if (state.fire === 'clear' && !busy) clear()
    if (state.fire === 'solve' && !busy) onSolve()
    setGesture(hand ? state.gesture : null)
    setProgress(state.progress)
    render()
  }

  const { videoRef, status, error, aspect, start, stop } = useHandTracker(onFrame)
  aspectRef.current = aspect
  const isOn = status === 'on'

  useImperativeHandle(ref, () => ({
    png: () => (strokes.current.isEmpty ? null : toPng(strokes.current.list, aspectRef.current)),
  }))

  useEffect(() => {
    loadClassifier().then((loaded) => {
      classifier.current = loaded
      if (loaded) setTrained({ accuracy: loaded.accuracy })
    })
  }, [])

  useEffect(() => {
    const observer = new ResizeObserver(render)
    observer.observe(canvasRef.current!)
    return () => observer.disconnect()
  }, [render])

  const place = (e: PointerEvent): Point => {
    const box = canvasRef.current!.getBoundingClientRect()
    return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height }
  }
  const pointerDown = (e: PointerEvent) => {
    if (busy || pointer.current !== null || e.button !== 0) return
    pointer.current = e.pointerId
    canvasRef.current!.setPointerCapture(e.pointerId)
    strokes.current.lift()
    strokes.current.add(place(e))
    changed()
  }
  const pointerMove = (e: PointerEvent) => {
    if (e.pointerId !== pointer.current) return
    strokes.current.add(place(e))
    render()
  }
  const pointerUp = (e: PointerEvent) => {
    if (e.pointerId !== pointer.current) return
    pointer.current = null
    strokes.current.lift()
  }

  return (
    <section aria-label="Drawing board">
      <div className="relative overflow-hidden rounded-xl border-4 border-frame bg-slate" style={{ aspectRatio: aspect }}>
        <video
          ref={videoRef}
          muted
          playsInline
          className={`absolute inset-0 size-full -scale-x-100 object-fill brightness-50 ${status === 'off' ? 'invisible' : ''}`}
        />
        <canvas
          ref={canvasRef}
          aria-label="Draw your maths problem here"
          className="absolute inset-0 size-full cursor-crosshair touch-none"
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onPointerCancel={pointerUp}
        />
        {empty && !isOn && (
          <p className="pointer-events-none absolute inset-0 grid place-content-center px-6 text-center font-hand text-2xl text-chalk/70 sm:text-3xl">
            {status === 'starting' ? 'Starting hand tracking…' : 'Draw a problem here, like 2x + 3 = 11'}
          </p>
        )}
        {isOn && (
          <div className="pointer-events-none absolute bottom-3 left-3 overflow-hidden rounded-md bg-ground/90 text-sm">
            <p className="px-3 py-1.5" role="status">{gesture ? LABELS[gesture] : 'Show your hand to the camera'}</p>
            <div className="h-1 origin-left bg-ink" style={{ transform: `scaleX(${progress})` }} />
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn btn-main" disabled={busy || empty} onClick={onSolve}>Read my drawing</button>
        <button className="btn" onClick={isOn || status === 'starting' ? stop : start}>
          {status === 'off' ? 'Turn on hand tracking' : status === 'starting' ? 'Cancel' : 'Turn off camera'}
        </button>
        <button className="btn" disabled={busy || empty} onClick={() => { strokes.current.undo(); changed() }}>Undo</button>
        <button className="btn" disabled={busy || empty} onClick={clear}>Clear</button>
      </div>
      {error && <p role="alert" className="mt-3 text-coral">{error}</p>}

      <ul className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        {GUIDE.map(([icon, pose, action]) => (
          <li key={action} className={`flex items-center gap-3 ${isOn && gesture === action ? 'text-ink' : 'text-chalk'}`}>
            <span className="text-2xl" aria-hidden>{icon}</span>
            <span className="text-sm leading-tight">{pose}<br /><strong>to {action}</strong></span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-chalk/70">
        Your video stays in your browser. Only the finished drawing is sent. MediaPipe, which tracks your hand, sends
        Google usage and performance data, but not your video.{' '}
        {trained
          ? `Gestures use a trained model${trained.accuracy ? ` (${Math.round(trained.accuracy * 100)}% on unseen people)` : ''}.`
          : 'Gestures use finger-position rules.'}
      </p>
    </section>
  )
}
