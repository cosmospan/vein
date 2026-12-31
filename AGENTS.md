# Working on Vein

The engine lives in src/ and exports a native ABI and WebAssembly. Keep lib/core.mjs and demo/wasm.mjs aligned with any changed exports. The native path must report unsupported behavior accurately. Vein must run independently with only production dependencies. Keep browser comparisons in tests. Do not add external engines to the CLI, API or MCP server.

Build with npm run build. Use npm test for local coverage and npm run gate before a prerelease. The full gate requires the Chromium and Firefox Playwright builds. If Blood changes, review the rebuilt module and refresh runtime/vein.wasm before the full gate.

The public homepage is in site/. Change the shared demo in demo/, rebuild and run node tools/site.mjs to assemble edge/build. Check both normal and reduced motion. Keep provider credentials outside the repository.
