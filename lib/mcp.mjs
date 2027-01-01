import { backend } from './core.mjs'
import { version } from './version.mjs'
import { doctor } from './doctor.mjs'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { openSession } from './run.mjs'
import { fields, expectation, viewport } from './schema.mjs'
export async function serve(source, view) {
  // The operator selects one page at launch. Tool arguments cannot open files or origins.
  const page = await openSession(source, view)
  const server = new McpServer({ name: 'vein', version })
  const text = (x) => ({ content: [{ type: 'text', text: JSON.stringify(x) }] })
  server.registerTool(
    'doctor',
    {
      description:
        'Check the active Blood backend, layout, resize, hit testing and PNG export on an isolated fixture. Existing references remain valid.',
      inputSchema: {},
    },
    async () => text(doctor()),
  )
  server.registerTool(
    'observe',
    {
      description: 'Read the current scene, Blood backend, warnings and scoped control references.',
      inputSchema: {},
    },
    async () => text(page.observe()),
  )
  server.registerTool(
    'resize',
    {
      description:
        'Reflow the same page at a new viewport. Retains open popovers and returns fresh control references.',
      inputSchema: viewport.shape,
    },
    async ({ width, height }) => text(page.resize(width, height)),
  )
  server.registerTool(
    'act',
    {
      description:
        'Activate a visible declarative popover. Set expect.below to true to check gap, edge and tolerance. Inspect status and placement.delta before proceeding.',
      inputSchema: { ref: z.string(), expect: expectation.optional() },
    },
    async ({ ref, expect }) => text({ backend, ...page.act(ref, expect) }),
  )
  server.registerTool(
    'extract',
    {
      description: 'Extract schema fields and source evidence from the current static DOM.',
      inputSchema: { fields },
    },
    async (input) => text(page.extract(input.fields)),
  )
  server.registerTool(
    'capture',
    { description: 'Capture the current frame as a PNG.', inputSchema: {} },
    async () => ({
      content: [{ type: 'image', mimeType: 'image/png', data: page.frame.png().toString('base64') }],
    }),
  )
  await server.connect(new StdioServerTransport())
}
