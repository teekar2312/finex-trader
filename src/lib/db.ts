// Prisma client loader that busts webpack's module cache in dev mode when the
// generated PrismaClient class doesn't expose the models defined in the current
// schema. This lets us pick up Prisma schema regenerations without restarting
// the dev server.

import type { PrismaClient as PrismaClientType } from '@prisma/client'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClientType | undefined
  prismaSchemaSig: string | undefined
}

const REQUIRED_SIG =
  'killSwitch,latencyStat,pendingOrder,notification,pinStore,rateLimit,priceAlert,aiFeedback,backtest'

function clientHasAll(c: unknown): boolean {
  try {
    const r = c as Record<string, unknown>
    return (
      !!r.killSwitch &&
      !!r.latencyStat &&
      !!r.pendingOrder &&
      !!r.backtest &&
      !!r.notification &&
      !!r.pinStore &&
      !!r.rateLimit &&
      !!r.priceAlert &&
      !!r.aiFeedback
    )
  } catch {
    return false
  }
}

/**
 * Obtain Node's native `require` function, bypassing webpack's static analysis.
 * We use `__non_webpack_require__` (provided by webpack in Node-target builds)
 * or fall back to `eval('require')` so webpack cannot resolve the call target
 * at build time.
 */
function getNativeRequire(): NodeRequire {
  const g = globalThis as { __non_webpack_require__?: NodeRequire } & Record<string, unknown>
  if (typeof g.__non_webpack_require__ === 'function') return g.__non_webpack_require__ as NodeRequire
  return eval('require') as NodeRequire
}

/**
 * Delete every cached Prisma client module from Node's require cache so the
 * next `require('@prisma/client')` re-reads the freshly-generated files.
 */
function bustPrismaCache(nr: NodeRequire): void {
  try {
    for (const key of Object.keys(nr.cache)) {
      if (key.includes('/node_modules/.prisma/client/') || key.includes('/node_modules/@prisma/client/')) {
        delete nr.cache[key]
      }
    }
  } catch {
    // ignore
  }
}

/**
 * Dynamically load the PrismaClient constructor at runtime, busting Node's
 * require cache for the Prisma client files first. This picks up schema
 * regenerations without a dev-server restart.
 */
function loadFreshPrismaClientCtor(): new (opts?: { log: string[] }) => PrismaClientType {
  const nr = getNativeRequire()
  bustPrismaCache(nr)
  // Construct the module name dynamically so webpack can't resolve it.
  const moduleName = ['@prisma', '/client'].join('')
  try {
    const mod = nr(moduleName)
    const Ctor = mod?.PrismaClient || mod?.default?.PrismaClient
    if (typeof Ctor === 'function') return Ctor as new (opts?: { log: string[] }) => PrismaClientType
  } catch {
    // ignore
  }
  // Last resort: fall back to the static import's class.
  return nr(moduleName).PrismaClient as new (opts?: { log: string[] }) => PrismaClientType
}

let db: PrismaClientType
const cached = globalForPrisma.prisma
if (cached && globalForPrisma.prismaSchemaSig === REQUIRED_SIG && clientHasAll(cached)) {
  db = cached
} else {
  let Ctor = loadFreshPrismaClientCtor()
  db = new Ctor({ log: ['error', 'warn'] })
  if (!clientHasAll(db) && process.env.NODE_ENV !== 'production') {
    Ctor = loadFreshPrismaClientCtor()
    db = new Ctor({ log: ['error', 'warn'] })
  }
  globalForPrisma.prisma = db
  globalForPrisma.prismaSchemaSig = REQUIRED_SIG
}

export { db }