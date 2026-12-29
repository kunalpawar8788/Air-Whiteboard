export type Step = { explain: string; math: string; latex: string | null; checked: boolean }
export type Solution = {
  latex: string
  answers: string[]
  note: string
  steps: Step[]
  ai_answers: string[]
  status: 'verified' | 'mismatch' | 'unchecked' | 'exact'
  message: string
}

async function post<T>(path: string, body: unknown): Promise<T> {
  let reply: Response
  try {
    reply = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error("Can't reach the solver. Check your connection and try again.")
  }
  const data = await reply.json().catch(() => null)
  if (!reply.ok || !data) {
    throw new Error(typeof data?.detail === 'string' ? data.detail : 'The solver is not available right now.')
  }
  return data
}

export const readDrawing = (image: string) => post<{ problem: string; confident: boolean }>('/api/read', { image })
export const solveProblem = (problem: string) => post<Solution>('/api/solve', { problem })
