import { z } from 'zod'
export const expectation = z
  .strictObject({
    selector: z.string().min(1).max(256),
    below: z.boolean().optional(),
    edge: z.enum(['left', 'right']).optional(),
    gap: z.int().min(-16384).max(16384).optional(),
    tolerance: z.int().min(0).max(1024).optional(),
  })
  .refine(
    ({ below, gap, edge, tolerance }) =>
      below === true || (gap === undefined && edge === undefined && tolerance === undefined),
    'Set below to true to check gap, edge or tolerance',
  )
