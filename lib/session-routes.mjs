import { z } from 'zod'
import { formats } from './formats.mjs'
import { fields, viewport, expectation } from './schema.mjs'

export const routes = new Map([
  ['/observe', [z.strictObject({}), (page) => page.observe()]],
  [
    '/read',
    [
      z.strictObject({ formats: z.array(z.enum(formats)).min(1).max(formats.length) }),
      (page, input) => page.read(input.formats),
    ],
  ],
  ['/extract', [z.strictObject({ fields }), (page, input) => page.extract(input.fields)]],
  ['/resize', [viewport, (page, input) => page.resize(input.width, input.height)]],
  [
    '/act',
    [
      z.strictObject({ ref: z.string().min(1).max(256), expect: expectation.optional() }),
      (page, input) => page.act(input.ref, input.expect),
    ],
  ],
  [
    '/capture',
    [
      z.strictObject({ format: z.enum(['png', 'pdf']).optional(), fullPage: z.boolean().optional() }),
      (page, input) => page.capture(input),
    ],
  ],
])
