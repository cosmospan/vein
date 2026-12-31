import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { layoutHTML, parseLayout, layoutHash } from '../examples/layout.mjs'
import { Session } from '../index.mjs'

test('playground links accept only the bounded fixture settings', () => {
  for (const hash of [
    '',
    '#',
    '#width=900&width=390',
    '#width=390&feature=0',
    '#width=390&stack=x',
    '#width=-1',
    '#width=780',
    '#width=900&menu=untrusted',
    '#width=900&html=foo',
    '#width=900&' + 'x'.repeat(128),
  ]) {
    assert.throws(() => parseLayout(hash), /Invalid playground settings/)
  }
})

test('playground presets round trip and render the reported placement in a session', () => {
  const fixture = readFileSync('examples/directory.html', 'utf8')
  const job = JSON.parse(readFileSync('examples/job.json', 'utf8'))
  for (const width of [390, 900, 1024, 1280])
    for (const stack of [true, false])
      for (const feature of [true, false])
        for (const menu of ['closed', 'open', 'origin']) {
          const settings = { width, stack, feature, menu }
          const hash = layoutHash(settings)
          assert.deepEqual(parseLayout(hash), settings)
          const session = new Session(layoutHTML(fixture, settings), 'directory.html', width, 800)
          const button = session.observe().controls.find((c) => c.name === 'Categories')
          assert.equal(button.actionable, true, hash)
          const panel = session.doc.querySelector('#menu')
          assert.equal(session.frame.elements.has(panel), false)
          if (menu === 'closed') continue
          const result = session.act(button.ref, job.expect)
          assert.equal(result.status, menu === 'open' ? 'verified' : 'placement_mismatch', hash)
          const [x, y, w, h] = button.box
          assert.deepEqual(
            result.observed,
            menu === 'open' ? [x + w - 264, y + h + 8, 264, 146] : [0, 0, 264, 146],
            hash,
          )
          const expected = [x + w - 264, y + h + 8]
          assert.deepEqual(result.placement.expectedOrigin, expected)
          assert.deepEqual(
            result.placement.delta,
            menu === 'open' ? [0, 0] : expected.map((value) => -value),
          )
          assert.deepEqual(session.frame.elements.get(panel).box, result.observed)
          assert.deepEqual(session.frame.warnings, [])
        }
})
