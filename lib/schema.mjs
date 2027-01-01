import { z } from 'zod'
import { expectation } from './expectation.mjs'
import { maxDimension } from './viewport.mjs'
export { expectation }
export const fields = z.record(
  z.string().min(1).max(128),
  z.union([
    z.string().min(1).max(256),
    z.strictObject({
      selector: z.string().min(1).max(256),
      attr: z.string().optional(),
      all: z.boolean().optional(),
    }),
  ]),
)
const dimension = z.int().min(1).max(maxDimension)
export const viewport = z.strictObject({ width: dimension, height: dimension })
export const config = z.strictObject({
  viewport: viewport.optional(),
  fields: fields.optional(),
  click: z.string().min(1).max(256).optional(),
  expect: expectation.optional(),
  waitFor: z.string().min(1).max(256).optional(),
  capture: z.boolean().optional(),
})
