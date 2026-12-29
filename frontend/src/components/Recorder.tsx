import { useRef, useState } from 'react'
import { GESTURES, type Gesture, squareUp, toFeatures } from '../lib/gestures'
import { type Hand, useHandTracker } from '../lib/useHandTracker'

type Sample = { person: string; gesture: Gesture; features: number[] }
const PER_CLIP = 100
const HOW: Record<Gesture, string> = {
  draw: 'One finger up',
  move: 'Two fingers up',
  clear: 'Open palm',
  solve: 'Thumbs up',
  none: 'Anything else: fist, relaxed hand, three fingers',
}

/** Records hand points for ml/train.py. No video or photos are saved. */
export function Recorder() {
  const [person, setPerson] = useState('')
  const [samples, setSamples] = useState<Sample[]>([])
  const [active, setActive] = useState<Gesture | null>(null)
  const [message, setMessage] = useState('')
  const clip = useRef<{ gesture: Gesture; startAt: number; items: Sample[] } | null>(null)
  const aspectRef = useRef(16 / 9)
  const name = person.trim()

  const { videoRef, status, error, aspect, start, stop } = useHandTracker((hand: Hand | null, now: number) => {
    const c = clip.current
    if (!c) return
    if (now < c.startAt) return setMessage(`Get ready: ${Math.ceil((c.startAt - now) / 1000)}`)
    if (hand) {
      const features = toFeatures(squareUp(hand.landmarks, aspectRef.current), hand.isLeft)
      c.items.push({ person: name, gesture: c.gesture, features })
    }
    setMessage(hand ? `Recording ${c.items.length} of ${PER_CLIP}. Turn and tilt your hand slowly.` : "I can't see your hand.")
    if (c.items.length >= PER_CLIP) {
      const items = c.items
      clip.current = null
      setSamples((all) => [...all, ...items])
      setActive(null)
      setMessage(`Saved ${items.length} samples.`)
    }
  })
  aspectRef.current = aspect

  const record = (gesture: Gesture) => {
    clip.current = { gesture, startAt: performance.now() + 3000, items: [] }
    setActive(gesture)
  }
  const cancel = () => {
    clip.current = null
    setActive(null)
    setMessage('')
  }
  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(samples)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `gestures-${name.replace(/[^\w-]+/g, '_') || 'samples'}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[3fr_2fr]">
      <section aria-label="Camera">
        <div className="relative overflow-hidden rounded-xl border-4 border-frame bg-slate" style={{ aspectRatio: aspect }}>
          <video ref={videoRef} muted playsInline className="absolute inset-0 size-full -scale-x-100 object-fill" />
          <p role="status" className="absolute inset-x-0 bottom-0 bg-ground/85 px-4 py-2 empty:hidden">{message}</p>
        </div>
        <button className="btn btn-main mt-4" onClick={status === 'off' ? start : () => { cancel(); stop() }}>
          {status === 'off' ? 'Turn on camera' : status === 'starting' ? 'Cancel' : 'Turn off camera'}
        </button>
        {error && <p role="alert" className="mt-3 text-coral">{error}</p>}
      </section>

      <section>
        <h1 className="font-hand text-3xl">Record gesture samples</h1>
        <p className="mt-2">Record each gesture 3 times or more, near and far, with both hands. Ask at least 5 people to help. Only hand points are saved, never video.</p>
        <label className="mt-5 block">
          Nickname for this person
          <input className="field mt-1" value={person} maxLength={30} disabled={active !== null} onChange={(e) => setPerson(e.target.value)} />
        </label>
        <ul className="mt-5 divide-y divide-chalk/20">
          {GESTURES.map((g) => (
            <li key={g} className="flex items-center justify-between gap-4 py-3">
              <span><strong>{g}</strong> ({samples.filter((s) => s.gesture === g).length})<br /><span className="text-sm text-chalk/80">{HOW[g]}</span></span>
              {active === g ? (
                <button className="btn" onClick={cancel}>Stop</button>
              ) : (
                <button className="btn" disabled={status !== 'on' || !name || active !== null} onClick={() => record(g)}>Record {g}</button>
              )}
            </li>
          ))}
        </ul>
        <button className="btn btn-main mt-4" disabled={!samples.length || active !== null} onClick={download}>Download {samples.length} samples</button>
        <p className="mt-3 text-sm text-chalk/80">Download before you leave this page. Put the files in <code>ml/data</code>, then run <code>ml/train.py</code>.</p>
      </section>
    </div>
  )
}
