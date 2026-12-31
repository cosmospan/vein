import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { openSession, fields, expectation } from './run.mjs'
export async function serve(source) {
  // The operator selects one page at launch. Tool arguments cannot open files or origins.
  const page = await openSession(source)
  const server = new McpServer({ name: 'vein', version: '0.1.0-alpha.2' })
  const text = (x) => ({ content: [{ type: 'text', text: JSON.stringify(x) }] })
  server.registerTool(
    'observe',
    { description: 'Read the current native scene and scoped control references.', inputSchema: {} },
    async () => text(page.observe()),
  )
  server.registerTool(
    'act',
    {
      description:
        'Activate a visible declarative popover. Check the returned status before proceeding.',
      inputSchema: { ref: z.string(), expect: expectation.optional() },
    },
    async ({ ref, expect }) => text(page.act(ref, expect)),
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
    { description: 'Capture the current native frame.', inputSchema: {} },
    async () => ({
      content: [{ type: 'image', mimeType: 'image/png', data: page.frame.png().toString('base64') }],
    }),
  )
  await server.connect(new StdioServerTransport())
}
