import { type FormEvent, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { readDrawing, type Solution, solveProblem } from './lib/api'
import { Board, type BoardHandle } from './components/Board'
import { SolutionView } from './components/SolutionView'

const Recorder = lazy(() => import('./components/Recorder').then((m) => ({ default: m.Recorder })))
const EXAMPLES = ['x^2 - 5x + 6 = 0', '1/2 + 1/3', 'x + y = 10, x - y = 2']

function Whiteboard() {
  const board = useRef<BoardHandle>(null)
  const input = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState<'' | 'reading' | 'solving'>('')
  const [hint, setHint] = useState('')
  const [error, setError] = useState('')
  const [solution, setSolution] = useState<Solution | null>(null)
  // True after a drawing is read, so a second thumbs up means "yes, solve it".
  const awaitingYes = useRef(false)

  const run = async (kind: 'reading' | 'solving', job: () => Promise<void>) => {
    if (busy) return
    setBusy(kind)
    setError('')
    setHint('')
    try {
      await job()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    } finally {
      setBusy('')
    }
  }

  const solve = (text: string) =>
    run('solving', async () => {
      awaitingYes.current = false
      setSolution(null)
      setSolution(await solveProblem(text))
    })

  const read = () =>
    run('reading', async () => {
      const png = board.current?.png()
      if (!png) throw new Error('Draw a problem first.')
      setSolution(null)
      const result = await readDrawing(png)
      if (!result.problem.trim()) throw new Error("I couldn't find any maths there. Try drawing it larger.")
      setProblem(result.problem)
      awaitingYes.current = true
      setHint(result.confident ? 'Is this right? Fix it if not, then solve.' : "I'm not sure about this one. Please check it, then solve.")
      input.current?.focus({ preventScroll: true })
    })

  const onDrawingChange = useCallback(() => {
    awaitingYes.current = false
  }, [])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (problem.trim()) solve(problem)
  }

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[3fr_2fr] lg:gap-10">
      <Board
        ref={board}
        busy={busy !== ''}
        onChange={onDrawingChange}
        onSolve={() => (awaitingYes.current && problem.trim() ? solve(problem) : read())}
      />
      <section aria-label="Solution">
        <form onSubmit={submit}>
          <label htmlFor="problem" className="font-hand text-2xl">Your problem</label>
          <div className="mt-2 flex gap-2">
            <input
              id="problem"
              ref={input}
              className="field"
              value={problem}
              maxLength={200}
              autoComplete="off"
              spellCheck={false}
              placeholder="Draw it, or type it here"
              onChange={(e) => setProblem(e.target.value)}
            />
            <button className="btn btn-main" disabled={busy !== '' || !problem.trim()}>Solve</button>
          </div>
        </form>
        <div role="status" className="mt-2 min-h-6">
          {busy === 'reading' ? 'Reading your drawing…' : busy === 'solving' ? 'Solving and checking…' : hint}
        </div>
        {error && <p role="alert" className="text-coral">{error}</p>}
        {solution && <SolutionView solution={solution} />}
        {!solution && !busy && !hint && (
          <div className="mt-4">
            <p className="text-chalk/80">Or try one of these:</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {EXAMPLES.map((ex) => (
                <button key={ex} className="btn" onClick={() => { setProblem(ex); solve(ex) }}>{ex}</button>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

export function App() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const update = () => setHash(location.hash)
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  const training = hash === '#train'

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-8">
      <header className="mb-6 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <a href="#" className="font-hand text-3xl font-bold text-ink">Air Whiteboard</a>
        <a href={training ? '#' : '#train'} className="underline underline-offset-4">{training ? 'Back to the board' : 'Train the gestures'}</a>
      </header>
      <main>{training ? <Suspense fallback="Loading…"><Recorder /></Suspense> : <Whiteboard />}</main>
    </div>
  )
}
