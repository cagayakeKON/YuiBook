import { z } from 'zod'
import { defineCommand, put } from './core.ts'

export const changeSettings = defineCommand({
  name: 'settings.change',
  description: '改几项设置',
  input: z.object({ place: z.string(), values: z.record(z.string(), z.unknown()) }),
  plan({ records, now }, { place, values }) {
    const old = records.settings.get(place)
    return [put('settings', { v: 1, ...old, id: place, updatedAt: now, values: { ...old?.values, ...values } })]
  },
})
