import { z } from 'zod'

const choice = z.enum(['again', 'known', 'skip'])
export type Choice = z.infer<typeof choice>
export const roundSchema = z
  .object({
    round: z.number().int().positive(),
    queue: z.array(z.string()),
    answers: z.array(z.object({ at: z.number().int().nonnegative(), choice })),
    reading: z.boolean(),
    meaning: z.boolean(),
  })
  .refine((s) => new Set(s.queue).size === s.queue.length && s.answers.every(({ at }, i) => at < s.queue.length && at > (s.answers[i - 1]?.at ?? -1)))
export type Round = z.infer<typeof roundSchema>

export function startRound(ids: string[], previous?: Round): Round {
  const queue = [...ids]
  if (previous)
    for (let i = queue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      const a = queue[i]
      const b = queue[j]
      if (a !== undefined && b !== undefined) {
        queue[i] = b
        queue[j] = a
      }
    }
  return { queue, answers: [], round: (previous?.round ?? 0) + 1, reading: previous?.reading ?? false, meaning: false }
}

export function progress(s: Round, marked: ReadonlySet<string>) {
  const last = s.answers.at(-1)
  const left = s.queue.filter((id) => marked.has(id))
  const index = s.queue.findIndex((id, i) => i > (last?.at ?? -1) && marked.has(id))
  return { index, left, last, known: s.answers.filter((a) => a.choice === 'known').length }
}
