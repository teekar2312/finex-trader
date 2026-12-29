import { describe, expect, it, beforeEach, vi } from "vitest";
import { GET as pendingOrdersGet } from "@/app/api/mt5/pending-orders/route";
import { POST as pendingOrderPost } from "@/app/api/mt5/pending-order/route";
import { DELETE as alertsDelete } from "@/app/api/alerts/route";
import { dbMock } from "../setup";

// Deterministic bridge: one live pending order on the broker side.
vi.mock("@/lib/mt5-client", () => ({
  getPendingOrders: vi.fn(async () => ({
    ok: true,
    reachable: true,
    data: [
      {
        ticket: 9001,
        symbol: "EURUSD",
        type: "BUY_LIMIT",
        volume: 0.2,
        price: 1.08,
        sl: 1.075,
        tp: 1.09,
        expiration: 4102444800, // 2100-01-01 (unix seconds)
        openTime: "2024-06-01T00:00:00Z",
      },
    ],
  })),
  MAGIC_NUMBER: 777,
}));

beforeEach(() => {
  for (const k of Object.keys(dbMock) as (keyof typeof dbMock)[]) {
    (dbMock[k] as { _reset: () => void })._reset();
  }
});

describe("GET /api/mt5/pending-orders (merged envelope)", () => {
  it("returns an `orders` array the UI can render", async () => {
    const res = await pendingOrdersGet();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(Array.isArray(json.orders)).toBe(true);
    expect(json.orders.length).toBeGreaterThan(0);
    expect(json.bridge).toBeDefined();
    expect(json.db).toBeDefined();
  });

  it("enriches live bridge rows with DB strategy attribution", async () => {
    await dbMock.pendingOrder.create({
      data: {
        ticket: 9001,
        symbol: "EURUSD",
        type: "BUY_LIMIT",
        lots: 0.2,
        price: 1.08,
        sl: 1.075,
        tp: 1.09,
        expiration: null,
        status: "ACTIVE",
        strategy: "breakout-15",
      },
    });
    const res = await pendingOrdersGet();
    const json = await res.json();
    const row = json.orders.find((o: { ticket: number }) => o.ticket === 9001);
    expect(row).toBeDefined();
    expect(row.strategy).toBe("breakout-15");
    expect(row.lots).toBe(0.2);
    expect(row.status).toBe("ACTIVE");
    // Bridge expiration (unix seconds) must surface as an ISO string.
    expect(typeof row.expiration).toBe("string");
  });

  it("includes DB-only ACTIVE rows the bridge no longer reports", async () => {
    await dbMock.pendingOrder.create({
      data: {
        ticket: 7002,
        symbol: "XAUUSD",
        type: "SELL_STOP",
        lots: 0.05,
        price: 2300,
        sl: 2310,
        tp: 2280,
        expiration: null,
        status: "ACTIVE",
        strategy: null,
      },
    });
    const res = await pendingOrdersGet();
    const json = await res.json();
    const tickets = json.orders.map((o: { ticket: number }) => o.ticket);
    expect(tickets).toContain(9001); // from bridge
    expect(tickets).toContain(7002); // db fallback
  });
});

describe("DELETE /api/alerts?id= (query param)", () => {
  it("soft-deletes an alert when the id comes from the query string", async () => {
    const created = await dbMock.priceAlert.create({
      data: { symbol: "XAUUSD", condition: "ABOVE", price: 2400, active: true, note: null },
    });
    const id = (created as { id: number }).id;

    // No JSON body — exactly what PriceAlerts.tsx sends.
    const req = new Request(`http://localhost/api/alerts?id=${id}`, { method: "DELETE" });
    const res = await alertsDelete(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);

    const after = await dbMock.priceAlert.findUnique({ where: { id } });
    expect((after as { active: boolean }).active).toBe(false);
  });

  it("still accepts the JSON body {id} form", async () => {
    const created = await dbMock.priceAlert.create({
      data: { symbol: "EURUSD", condition: "BELOW", price: 1.05, active: true, note: null },
    });
    const id = (created as { id: number }).id;

    const req = new Request("http://localhost/api/alerts", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const res = await alertsDelete(req);
    const json = await res.json();
    expect(json.ok).toBe(true);
  });

  it("rejects when no id is provided at all", async () => {
    const req = new Request("http://localhost/api/alerts", { method: "DELETE" });
    const res = await alertsDelete(req);
    expect(res.status).toBe(400);
  });
});

describe("POST /api/mt5/pending-order expiration normalization", () => {
  const base = {
    symbol: "XAUUSD",
    type: "BUY_STOP",
    price: 2400,
    lots: 0.05,
  };

  function post(body: Record<string, unknown>) {
    return pendingOrderPost(
      new Request("http://localhost/api/mt5/pending-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
    );
  }

  it("accepts an ISO/datetime-local string as expiration (validation runs before guards)", async () => {
    // Far-future datetime-local string, exactly like the UI sends.
    const res = await post({ ...base, expiration: "2100-06-01T14:30" });
    // Must NOT be a 400 about expiration — downstream guards may still block,
    // but the expiration itself must parse.
    const json = await res.json();
    expect(json.error ?? "").not.toContain("Expiration");
    expect(json.error ?? "").not.toContain("expiration");
  });

  it("rejects a past expiration with a clear message", async () => {
    const res = await post({ ...base, expiration: "2020-01-01T00:00" });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain("future");
  });

  it("rejects a garbage expiration string", async () => {
    const res = await post({ ...base, expiration: "not-a-date" });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toContain("Invalid expiration");
  });
});
