// Seed default settings into the database.
// Run with: bun run scripts/init-db.ts
import { db } from "../src/lib/db";
import { DEFAULT_PAIRS, DEFAULT_RISK, DEFAULT_STRATEGIES, saveSettings } from "../src/lib/settings";
import { log } from "../src/lib/log";

async function main() {
  console.log("Seeding FINEX Indonesia Trader defaults...");

  await saveSettings({
    mt5BridgeUrl: process.env.MT5_BRIDGE_URL || "http://localhost:8787",
    mt5Login: process.env.MT5_LOGIN || "",
    mt5Server: process.env.MT5_SERVER || "Finex-indo",
    mt5Path: process.env.MT5_PATH || "",
    groqDefaultModel: process.env.GROQ_DEFAULT_MODEL || "llama-3.3-70b-versatile",
    ollamaUrl: process.env.OLLAMA_URL || "http://localhost:11434",
    ollamaDefaultModel: process.env.OLLAMA_DEFAULT_MODEL || "llama3.1:8b",
    tradingMode: (process.env.TRADING_MODE as "manual" | "semi-auto" | "full-auto") || "manual",
    displayMode: (process.env.DISPLAY_MODE as "compact" | "dense" | "minimal") || "compact",
    risk: DEFAULT_RISK,
    pairs: DEFAULT_PAIRS,
    strategies: DEFAULT_STRATEGIES,
    session: {
      autoCloseAtSessionEnd: true,
      weekendBlock: true,
      enabledSessions: ["sydney", "tokyo", "london", "newyork"],
      enabledOverlaps: ["sydney-tokyo", "london-newyork"],
    },
  });

  await log("info", "system", "Database initialized with default settings");

  const count = await db.setting.count();
  console.log(`Done. ${count} settings rows.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
