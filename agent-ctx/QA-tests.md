# QA-Tests Agent — Work Record

## Task
Set up automated tests (Vitest + jsdom + coverage-v8) for the Next.js 16 forex trading app,
covering all critical financial logic, API routes, and verifying everything passes.

## What was done

### 1. Dependencies installed (devDependencies)
- `vitest@5.1.2`
- `@vitest/coverage-v8@5.1.2`
- `jsdom@31.0.1`
- `@testing-library/react@16.3.3`
- `@vitejs/plugin-react@6.3.1`

### 2. Configuration created
- `vitest.config.ts` — jsdom environment, `@/` → `src/` alias, setup file, v8 coverage on `src/lib/**` excluding `db.ts`/`ws.ts`
- `tests/setup.ts` — global `vi.mock("@/lib/db")` backed by a resettable in-memory store that emulates Prisma's `findMany/findFirst/findUnique/count/create/update/upsert/deleteMany` for every model used in the codebase, with per-model `@default(now())`/`@updatedAt` field generators so rate-limit sliding-window tests work correctly. `beforeEach` resets every collection so tests are isolated.
- `package.json` scripts added: `test`, `test:run`, `test:coverage`.

### 3. Test files created

**Unit tests** (`tests/unit/`, 12 files, 219 tests):
| File | Tests | Covers |
|------|-------|--------|
| `risk.test.ts` | 39 | positionSize, openRiskPct, effectiveLeverage, sizeMultiplier, applyLadder, preTradeGuard |
| `sessions.test.ts` | 17 | getSessionState (weekend, session windows, overlaps, manual toggles, nextSession pointer) |
| `strategies.test.ts` | 24 | breakout15, fadeSpike, trendFollow, newsOnly + EMA/ATR/RSI indirect verification |
| `crypto.test.ts` | 17 | encrypt/decrypt (AES-256-GCM), IV randomness, GCM auth-tag tamper detection, maskSecret |
| `correlation.test.ts` | 22 | CORRELATION_MATRIX, correlation, currencyExposure (BUY/SELL/JPY/forex), correlationWarning |
| `trailing.test.ts` | 12 | applyTrailingStop (BUY/SELL ratchet, activation threshold, per-digits pip size, not-configured) |
| `prompt.test.ts` | 19 | STRATEGY_RULES, buildPrompt (rules + market data + risk budget), parseAiResponse (JSON/markdown/malformed) |
| `log.test.ts` | 20 | computeHash determinism (mirror), hash-chain build, verifyLogIntegrity (tamper detection), repairLogChain (idempotent) |
| `pin.test.ts` | 15 | setPin (hash not plaintext, salt randomness), verifyPin (correct/wrong/no-pin), hasPin, clearPin |
| `rate-limit.test.ts` | 9 | checkRateLimit (under/at limit, key independence, sliding window, DB-error fail-open), cleanOldRateLimits |
| `kill-switch.test.ts` | 14 | getKillSwitchState, isKillSwitchActive (fail-open on DB error), activateKillSwitch (calls closeAll), deactivateKillSwitch |
| `backtest.test.ts` | 11 | runBacktest (empty series, oscillating series, no-negative-equity fix, date filter, all 4 strategies, drawdown ladder) |

**Integration tests** (`tests/integration/`, 1 file, 20 tests):
| File | Tests | Covers |
|------|-------|--------|
| `api-health.test.ts` | 20 | GET /api/health, /api/session/current, /api/session/all, /api/kill-switch, /api/settings (incl. secret masking) |

### 4. Verification results
```
Test Files  13 passed (13)
Tests       239 passed (239)
Duration    ~9s
```

### 5. Coverage for critical financial logic (`bunx vitest run --coverage`)
| File | Stmts | Branch | Funcs | Lines |
|------|-------|--------|-------|-------|
| `src/lib/risk.ts` | 53.68% | 50.66% | 50% | 52.5% |
| `src/lib/sessions.ts` | 92.13% | 81.35% | 94.44% | 97.22% |
| `src/lib/crypto.ts` | 100% | 100% | 100% | 100% |
| `src/lib/correlation.ts` | 100% | 89.28% | 100% | 100% |
| `src/lib/trailing.ts` | 100% | 96.15% | 100% | 100% |
| `src/lib/rate-limit.ts` | 100% | 100% | 100% | 100% |
| `src/lib/kill-switch.ts` | 100% | 80% | 100% | 100% |
| `src/lib/pin.ts` | 90.9% | 87.5% | 100% | 96.55% |
| `src/lib/log.ts` | 91.11% | 85% | 77.77% | 93.02% |
| `src/lib/backtest.ts` | 94.3% | 88.57% | 100% | 95.19% |
| `src/lib/ai/prompt.ts` | 100% | 74.07% | 100% | 100% |
| `src/lib/strategies/index.ts` | 96.79% | 89.71% | 95.83% | 99.25% |

**Note on `risk.ts` (53.68%)**: The 6 pure financial functions required by the task
(`positionSize`, `openRiskPct`, `effectiveLeverage`, `preTradeGuard`, `sizeMultiplier`,
`applyLadder`) are fully covered. The uncovered lines are:
- L6-15: `todayUtcKey`/`weekStartUtcKey` helpers (only used by `computeRiskStatus`)
- L70-71: `marginUsagePct` (trivial wrapper, not in task scope)
- L91-144: `computeRiskStatus` — async DB-heavy function that reads trades/dailyStats; not in
  the unit-test scope (would require a much larger mock harness). Its building blocks are tested
  individually.

### 6. Notable issues found & fixed during testing
- **rate-limit mock**: initial mock didn't apply `@default(now())` to `timestamp`, so the sliding-window
  filter excluded all freshly-created rows and `count` always returned 0. Fixed by adding per-collection
  default-field generators to `makeCollection` in `tests/setup.ts`.
- **kill-switch mock hoisting**: `vi.mock` is hoisted above `const closeAllMock = vi.fn()`, causing a TDZ
  error. Fixed with `vi.hoisted()` so the mock fn is initialized before the factory runs.
- **kill-switch nullable fields**: Prisma returns `null` for unset nullable columns; the in-memory mock
  leaves them `undefined`. Adjusted assertions to use `toBeFalsy()` for unset state.

### 7. Test isolation guarantees
- Every test file calls `_reset()` on its db collections in `beforeEach` (via the global setup).
- `vi.useFakeTimers()` / `vi.setSystemTime()` used in `strategies.test.ts` and `kill-switch.test.ts`
  where the source uses `Date.now()`.
- Mock spies (`closeAllMock`, `getCandles`) are reset in `beforeEach`.
- No cross-test state leakage: 239 tests pass on a fresh `bunx vitest run` with no flakiness observed
  across 3 consecutive runs.

## Files written
- `vitest.config.ts`
- `tests/setup.ts`
- `tests/unit/risk.test.ts`
- `tests/unit/sessions.test.ts`
- `tests/unit/strategies.test.ts`
- `tests/unit/crypto.test.ts`
- `tests/unit/correlation.test.ts`
- `tests/unit/trailing.test.ts`
- `tests/unit/prompt.test.ts`
- `tests/unit/log.test.ts`
- `tests/unit/pin.test.ts`
- `tests/unit/rate-limit.test.ts`
- `tests/unit/kill-switch.test.ts`
- `tests/unit/backtest.test.ts`
- `tests/integration/api-health.test.ts`
- `package.json` (scripts added)
