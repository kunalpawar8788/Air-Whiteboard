import type { Solution } from '../lib/api'
import { Maths } from './Maths'

const STATUS: Record<Solution['status'], [title: string, detail: string]> = {
  verified: ['Verified ✓', 'The AI and the exact solver found the same answer.'],
  mismatch: ['AI answer rejected', 'The AI got a different answer. The answer above comes from the exact solver.'],
  unchecked: ['Exact answer', "The AI's answer couldn't be compared, so trust the answer above."],
  exact: ['Exact answer', 'Worked out by SymPy, without AI.'],
}

export function SolutionView({ solution }: { solution: Solution }) {
  const [title, detail] = STATUS[solution.status]
  const isBad = solution.status === 'mismatch'
  return (
    <div className="mt-8" aria-live="polite">
      <Maths latex={solution.latex} block />
      <div className="my-5 border-y border-chalk/25 py-5 text-center text-2xl text-ink">
        {solution.answers.map((a) => <Maths key={a} latex={a} block />)}
        {solution.note && <p className="text-lg">{solution.note}</p>}
      </div>
      <p className={isBad ? 'text-coral' : ''}><strong>{title}.</strong> {detail}</p>
      {solution.message && <p className="mt-2 text-chalk/80">{solution.message}</p>}

      {solution.steps.length > 0 && (
        <>
          <h2 className="mt-7 font-hand text-2xl">{isBad ? "The AI's working (contains a mistake)" : 'Step by step'}</h2>
          <ol className="mt-3 space-y-5">
            {solution.steps.map((step, i) => (
              <li key={i} className="grid grid-cols-[1.75rem_1fr] gap-x-2">
                <span className="font-hand text-xl leading-7 text-ink">{i + 1}</span>
                <div>
                  <p>{step.explain}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-lg">
                    {step.latex ? <Maths latex={step.latex} /> : <span>{step.math}</span>}
                    {step.checked && <span className="text-sm text-mint">✓ checked</span>}
                  </div>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-5 text-sm text-chalk/70">
            “Checked” means exact maths confirmed that the line keeps the same answer. Other lines may still be useful working.
          </p>
        </>
      )}
    </div>
  )
}
