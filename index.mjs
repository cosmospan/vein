// Public Node entry point. All operations use the same Blood backend.
export { readDocument } from './lib/document.mjs'
export { doctor } from './lib/doctor.mjs'
export { backend } from './lib/core.mjs'
export { Session, scrape, staticPage } from './lib/session.mjs'
export { openSession, run } from './lib/run.mjs'
export { crawl } from './lib/crawl.mjs'

// Keep HTTP and schema dependencies off the normal Node import path.
export async function serveBatch(manifest) {
  return (await import('./lib/server.mjs')).serveBatch(manifest)
}
