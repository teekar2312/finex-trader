import { vi, beforeEach } from "vitest";

/**
 * Global test setup.
 *
 * Provides a resettable in-memory mock for `@/lib/db` so tests can exercise
 * any code path that touches Prisma without needing a real SQLite file or
 * schema push. Individual test files can override specific db methods with
 * `vi.mocked(db.<model>.<method>).mockResolvedValue(...)` for tighter control.
 *
 * Each model is backed by an array + simple helper functions that approximate
 * Prisma's `findMany`, `findFirst`, `create`, `update`, `upsert`, `count`,
 * `deleteMany` semantics (only the bits the codebase actually uses).
 */

type Row = Record<string, unknown> & { id?: number; key?: string };

function makeCollection<T extends Row>(defaults?: Record<string, () => unknown>) {
  let rows: T[] = [];
  let nextId = 1;
  const applyDefaults = (data: Partial<T>): T => {
    const out = { ...(data as Record<string, unknown>) } as Record<string, unknown>;
    if (defaults) {
      for (const [k, gen] of Object.entries(defaults)) {
        if (out[k] === undefined) out[k] = gen();
      }
    }
    return out as T;
  };
  const api = {
    _reset() {
      rows = [];
      nextId = 1;
    },
    _rows() {
      return rows;
    },
    _seed(r: T) {
      if (r.id === undefined) r.id = nextId++;
      rows.push(r);
      return r;
    },
    async findMany(opts?: { where?: Record<string, unknown>; orderBy?: unknown; take?: number; select?: unknown }) {
      let out = [...rows];
      if (opts?.where) out = out.filter((r) => matches(r, opts.where!));
      if (opts?.orderBy) {
        const ord = opts.orderBy as Record<string, "asc" | "desc">;
        for (const [k, dir] of Object.entries(ord)) {
          out.sort((a, b) => cmp(a[k], b[k], dir));
        }
      }
      if (opts?.take !== undefined) out = out.slice(0, opts.take);
      if (opts?.select) out = out.map((r) => project(r, opts.select as Record<string, boolean>)) as T[];
      return out;
    },
    async findFirst(opts?: { where?: Record<string, unknown>; orderBy?: unknown; select?: unknown }) {
      let out = [...rows];
      if (opts?.where) out = out.filter((r) => matches(r, opts.where!));
      if (opts?.orderBy) {
        const ord = opts.orderBy as Record<string, "asc" | "desc">;
        for (const [k, dir] of Object.entries(ord)) {
          out.sort((a, b) => cmp(a[k], b[k], dir));
        }
      }
      const first = out[0];
      if (!first) return null;
      if (opts?.select) return project(first, opts.select as Record<string, boolean>);
      return first;
    },
    async findUnique(opts: { where: Record<string, unknown>; select?: unknown }) {
      const r = rows.find((x) => matches(x, opts.where));
      if (!r) return null;
      if (opts.select) return project(r, opts.select as Record<string, boolean>);
      return r;
    },
    async count(opts?: { where?: Record<string, unknown> }) {
      if (!opts?.where) return rows.length;
      return rows.filter((r) => matches(r, opts.where!)).length;
    },
    async create(opts: { data: Partial<T> }) {
      const data = applyDefaults(opts.data);
      if ((data as Row).id === undefined) (data as Row).id = nextId++;
      rows.push(data);
      return data;
    },
    async createMany(opts: { data: Partial<T>[] }) {
      let count = 0;
      for (const d of opts.data) {
        const data = applyDefaults(d);
        if ((data as Row).id === undefined) (data as Row).id = nextId++;
        rows.push(data);
        count++;
      }
      return { count };
    },
    async aggregate(opts: {
      where?: Record<string, unknown>;
      _count?: Record<string, boolean>;
      _min?: Record<string, boolean>;
      _max?: Record<string, boolean>;
    }) {
      let out = [...rows];
      if (opts?.where) out = out.filter((r) => matches(r, opts.where!));
      const result: Record<string, unknown> = {};
      if (opts._count) {
        result._count = opts._count._all ? out.length : { _all: out.length };
      }
      if (opts._min) {
        const mins: Record<string, unknown> = {};
        for (const k of Object.keys(opts._min)) {
          const vals = out.map((r) => r[k]).filter((v) => v != null);
          mins[k] = vals.length ? vals.reduce((a, b) => (a < b ? a : b)) : null;
        }
        result._min = mins;
      }
      if (opts._max) {
        const maxs: Record<string, unknown> = {};
        for (const k of Object.keys(opts._max)) {
          const vals = out.map((r) => r[k]).filter((v) => v != null);
          maxs[k] = vals.length ? vals.reduce((a, b) => (a > b ? a : b)) : null;
        }
        result._max = maxs;
      }
      return result;
    },
    async update(opts: { where: Record<string, unknown>; data: Partial<T> }) {
      const idx = rows.findIndex((r) => matches(r, opts.where));
      if (idx === -1) throw new Error("Record not found");
      rows[idx] = { ...rows[idx], ...opts.data };
      return rows[idx];
    },
    async updateMany(opts: { where: Record<string, unknown>; data: Partial<T> }) {
      let count = 0;
      for (let i = 0; i < rows.length; i++) {
        if (matches(rows[i], opts.where)) {
          rows[i] = { ...rows[i], ...opts.data };
          count++;
        }
      }
      return { count };
    },
    async upsert(opts: {
      where: Record<string, unknown>;
      create: Partial<T>;
      update: Partial<T>;
    }) {
      const idx = rows.findIndex((r) => matches(r, opts.where));
      if (idx === -1) {
        const data = applyDefaults(opts.create);
        if ((data as Row).id === undefined && opts.where.id !== undefined) {
          (data as Row).id = opts.where.id as number;
        }
        rows.push(data);
        return data;
      }
      rows[idx] = { ...rows[idx], ...opts.update };
      return rows[idx];
    },
    async deleteMany(opts?: { where?: Record<string, unknown> }) {
      const before = rows.length;
      if (!opts?.where) {
        rows = [];
        return { count: before };
      }
      const keep: T[] = [];
      const removed: T[] = [];
      for (const r of rows) {
        if (matches(r, opts.where!)) removed.push(r);
        else keep.push(r);
      }
      rows = keep;
      return { count: removed.length };
    },
  };
  return api;
}

function matches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  for (const [k, v] of Object.entries(where)) {
    if (v === undefined) continue;
    if (v && typeof v === "object") {
      const cond = v as Record<string, unknown>;
      const rv = row[k];
      if (cond.gte !== undefined && !(Number(rv) >= Number(cond.gte))) return false;
      if (cond.gt !== undefined && !(Number(rv) > Number(cond.gt))) return false;
      if (cond.lte !== undefined && !(Number(rv) <= Number(cond.lte))) return false;
      if (cond.lt !== undefined && !(Number(rv) < Number(cond.lt))) return false;
      if (cond.equals !== undefined && rv !== cond.equals) return false;
      if (cond.in !== undefined && !Array.isArray(cond.in)) return false;
      if (cond.in !== undefined && !(cond.in as unknown[]).includes(rv)) return false;
    } else {
      if (row[k] !== v) return false;
    }
  }
  return true;
}

function cmp(a: unknown, b: unknown, dir: "asc" | "desc"): number {
  if (a == null && b == null) return 0;
  if (a == null) return dir === "asc" ? -1 : 1;
  if (b == null) return dir === "asc" ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") {
    return dir === "asc" ? a - b : b - a;
  }
  const sa = String(a);
  const sb = String(b);
  return dir === "asc" ? sa.localeCompare(sb) : sb.localeCompare(sa);
}

function project<T extends Row>(r: T, sel: Record<string, boolean>): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(sel)) {
    if (v) (out as Record<string, unknown>)[k] = r[k];
  }
  return out;
}

// Build the mock db with one collection per Prisma model the codebase uses.
export const dbMock = {
  setting: makeCollection(),
  trade: makeCollection({ createdAt: () => new Date(), openTime: () => new Date() }),
  pendingOrder: makeCollection({ createdAt: () => new Date(), updatedAt: () => new Date() }),
  signal: makeCollection({ createdAt: () => new Date() }),
  newsEvent: makeCollection(),
  log: makeCollection({ createdAt: () => new Date() }),
  dailyStats: makeCollection({ updatedAt: () => new Date() }),
  killSwitch: makeCollection({ createdAt: () => new Date(), updatedAt: () => new Date() }),
  priceAlert: makeCollection({ createdAt: () => new Date() }),
  tradeJournal: makeCollection({ entryDate: () => new Date() }),
  aiFeedback: makeCollection({ createdAt: () => new Date() }),
  backtest: makeCollection({ createdAt: () => new Date() }),
  latencyStat: makeCollection({ timestamp: () => new Date() }),
  notification: makeCollection({ createdAt: () => new Date() }),
  pinStore: makeCollection({ updatedAt: () => new Date() }),
  rateLimit: makeCollection({ timestamp: () => new Date() }),
  candleBar: makeCollection(),
};

export function resetDbMock() {
  for (const k of Object.keys(dbMock) as (keyof typeof dbMock)[]) {
    (dbMock[k] as ReturnType<typeof makeCollection>)._reset();
  }
}

vi.mock("@/lib/db", () => ({ db: dbMock }));

// Reset every collection between tests so tests are isolated.
beforeEach(() => {
  resetDbMock();
});
