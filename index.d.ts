import type { Buffer } from 'node:buffer'

export type Backend = 'wasm' | 'native'
export const backend: Backend
export function doctor(): {
  ok: true
  version: string
  node: string
  platform: string
  arch: string
  backend: Backend
  layout: true
  hitTest: true
  resize: true
  png: true
  scripts: false
}

export interface Viewport {
  width: number
  height: number
}
export type Box = [x: number, y: number, width: number, height: number]
export interface Control {
  ref: string
  name: string
  role: string
  box: Box
  actionable: boolean
}
interface Source {
  engine: 'vein'
  backend: Backend
  source: string
}
interface Snapshot extends Source {
  snapshot: string
  digest: string
}
export interface Observation extends Snapshot {
  controls: Control[]
  limitReached: boolean
  warnings: string[]
  viewport: Viewport
}

export interface DocumentData {
  text: string
  markdown: string
  /** Serialized, untrusted markup, including inert scripts. */
  html: string
  links: Array<{ href: string; label: string; url: string | null }>
  tables: Array<{ caption: string; rows: string[][] }>
  metadata: {
    title: string
    language: string | null
    description: string | null
    author: string | null
    canonical: string | null
  }
}
export type Format = keyof DocumentData
export interface DocumentResult<K extends Format> extends Source {
  mode: 'source-dom'
  warnings: string[]
  data: Pick<DocumentData, K>
}
/** Load one source and export the requested formats, defaulting to text. */
export function readDocument(source: string): Promise<DocumentResult<'text'> & { digest: string }>
export function readDocument<const K extends Format>(
  source: string,
  formats: readonly K[],
): Promise<DocumentResult<K> & { digest: string }>

export type Field =
  | string
  | {
      selector: string
      attr?: 'href' | 'title' | 'datetime' | 'alt' | 'src' | `data-${string}`
      all?: boolean
    }
export type Fields = Record<string, Field>
export interface Evidence {
  snapshot: string
  selector: string
  attr: string | null
  indices: number[]
}
type FieldValue<F> = F extends { all: true }
  ? string[]
  : F extends { all?: boolean }
    ? true extends F['all']
      ? string | string[]
      : string
    : string
export interface Extraction<F extends Fields> extends Snapshot {
  observedAt: string
  complete: boolean
  data: { [K in keyof F]: FieldValue<F[K]> | null }
  evidence: Partial<Record<keyof F, Evidence>>
  errors: Partial<
    Record<keyof F, 'missing' | 'ambiguous' | 'incomplete_list' | 'output_limit' | 'invalid'>
  >
}
export interface StaticResult<F extends Fields> extends Extraction<F> {
  mode: 'source-dom'
  warnings: string[]
}
export function scrape<const F extends Fields>(source: string, fields: F): Promise<StaticResult<F>>
/** Queryable subset of the parsed document. */
export interface DOMNode {
  textContent: string | null
  nodeType: number
}
export interface DOMElement extends DOMNode {
  localName: string
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  querySelector(selector: string): DOMElement | null
  querySelectorAll(selector: string): ArrayLike<DOMElement>
}
export interface ParsedDocument extends DOMNode {
  title: string
  documentElement: DOMElement
  body: DOMElement
  getElementById(id: string): DOMElement | null
  querySelector(selector: string): DOMElement | null
  querySelectorAll(selector: string): ArrayLike<DOMElement>
}
export function staticPage<const F extends Fields>(
  html: string,
  source: string,
  fields: F,
): { doc: ParsedDocument; result: StaticResult<F> }
export type Expectation = { selector: string } & (
  | { below: true; edge?: 'left' | 'right'; gap?: number; tolerance?: number }
  | { below?: false; edge?: never; gap?: never; tolerance?: never }
)
export interface Placement {
  edge: 'left' | 'right'
  tolerance: number
  expectedGap: number
  observedGap: number
  expectedOrigin: [number, number]
  delta: [number, number]
}
export type Action =
  | {
      dispatched: false
      status: 'stale_ref' | 'not_actionable' | 'unsupported_action' | 'ambiguous_target'
    }
  | {
      dispatched: true
      status:
        | 'verified'
        | 'unverified'
        | 'not_visible'
        | 'placement_mismatch'
        | 'ambiguous_result'
        | 'unexpected_target'
        | 'not_sent'
      snapshot: string
      trigger: Box
      observed: Box | null
      placement?: Placement
    }
export interface CaptureOptions {
  format?: 'png' | 'pdf'
  fullPage?: boolean
}
export interface Frame {
  readonly rasterized: boolean
  readonly canvas: import('@napi-rs/canvas').Canvas
  readonly warnings: string[]
  readonly elements: ReadonlyMap<DOMElement, { box: Box; idx: number; el: DOMElement }>
  png(): Buffer
  front(element: DOMElement): boolean
}
export class Session {
  constructor(html: string, source?: string, width?: number, height?: number)
  readonly source: string
  readonly W: number
  readonly H: number
  readonly id: string
  readonly revision: number
  readonly snapshot: string
  readonly digest: string
  readonly doc: ParsedDocument
  readonly frame: Frame
  refresh(): void
  /** Reflow the same document. Successful resizes retire previous control references. */
  resize(width: number, height: number): Observation
  observe(): Observation
  act(ref: string, expect?: Expectation): Action
  extract<const F extends Fields>(fields: F): Extraction<F>
  read(): DocumentResult<'text'> & { snapshot: string }
  read<const K extends Format>(formats: readonly K[]): DocumentResult<K> & { snapshot: string }
  capture(options?: CaptureOptions): Buffer
}
export function openSession(source: string, viewport?: Viewport): Promise<Session>
export type Job = { viewport?: Viewport; fields?: Fields; waitFor?: string; capture?: boolean } & (
  { click: string; expect?: Expectation } | { click?: never; expect?: never }
)
export type RunResult<J extends Job> = Observation & {
  action: J extends { click: string } ? Action : Action | undefined
  png: J extends { capture: true } ? Buffer : Buffer | undefined
} & (J extends { fields: infer F extends Fields } ? Extraction<F> : Partial<Extraction<Fields>>)
export function run<const J extends Job = {}>(source: string, job?: J): Promise<RunResult<J>>
export interface CrawlOptions {
  checkpoint?: string
  resume?: boolean
  pages?: number
  depth?: number
  batch?: number
  link?: string
}
export interface CrawlResult<F extends Fields> {
  config: string
  backend: Backend
  queue: Array<{ url: string; depth: number }>
  records: StaticResult<F>[]
  failures: Array<{ url: string; error: string }>
  skipped: Record<'duplicate' | 'scope' | 'depth' | 'limit', number>
  complete: boolean
  finished: boolean
}
export function crawl<const F extends Fields>(
  source: string,
  fields: F,
  options?: CrawlOptions,
): Promise<CrawlResult<F>>

/** Loopback HTTP service. Only registered IDs can be requested. */
export function serveBatch(manifest: Readonly<Record<string, string>>): Promise<{
  url: string
  token: string
  close(): Promise<void>
}>
