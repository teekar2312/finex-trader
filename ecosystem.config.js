// ============================================================
//  FINEX Indonesia Trader - PM2 ecosystem
//  Cross-platform process manager config for both the Next.js
//  web app and the Python MT5 bridge.
//
//  Usage:
//    pm2 start ecosystem.config.js
//    pm2 stop ecosystem.config.js
//    pm2 restart ecosystem.config.js
//    pm2 logs
//    pm2 save           # persist process list (for pm2-startup)
//    pm2-startup install  # auto-respawn on boot (Linux/macOS)
// ============================================================
/* eslint-disable @typescript-eslint/no-require-imports */

const path = require("path");
const fs = require("fs");

const projectDir = __dirname;
const bridgeDir = path.join(projectDir, "bridge");
const logsDir = path.join(projectDir, "logs");

// Ensure logs directory exists
try {
  if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });
} catch {
  // ignore — pm2 will fall back to its default log location
}

// Load .env.local into env vars (best-effort)
function loadEnvFile(file) {
  const env = {};
  try {
    if (!fs.existsSync(file)) return env;
    const text = fs.readFileSync(file, "utf8");
    for (const rawLine of text.split("\n")) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const idx = line.indexOf("=");
      if (idx <= 0) continue;
      const k = line.slice(0, idx).trim().replace(/^"|"$/g, "");
      const v = line.slice(idx + 1).trim().replace(/^"|"$/g, "");
      if (k) env[k] = v;
    }
  } catch {
    // ignore
  }
  return env;
}

const envLocal = loadEnvFile(path.join(projectDir, ".env.local"));

module.exports = {
  apps: [
    // ------------------------------------------------------------------
    // Next.js web app (production server)
    // ------------------------------------------------------------------
    {
      name: "finex-web",
      cwd: projectDir,
      script: "node",
      args: "node_modules/next/dist/bin/next start -p 3000",
      // Alternative if you have a standalone build:
      // script: ".next/standalone/server.js",
      // args: "",
      env: {
        NODE_ENV: "production",
        PORT: 3000,
        ...envLocal,
      },
      env_production: {
        NODE_ENV: "production",
        PORT: 3000,
        ...envLocal,
      },
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      watch: false,
      max_memory_restart: "1G",
      // Restart policy: max 10 restarts per hour
      max_restarts: 10,
      min_uptime: "30s",
      restart_delay: 5000, // 5s between restarts
      // Log rotation (PM2 modules: pm2-logrotate must be installed)
      out_file: path.join(logsDir, "web-out.log"),
      error_file: path.join(logsDir, "web-error.log"),
      merge_logs: true,
      log_date_format: "YYYY-MM-DD HH:mm:ss Z",
      log_type: "json",
      // Graceful shutdown
      kill_timeout: 8000,
      listen_timeout: 10000,
      shutdown_with_message: true,
      // Cron-based restart (optional): restart at 4am daily to free memory
      // cron_restart: "0 4 * * *",
    },

    // ------------------------------------------------------------------
    // Python MT5 bridge
    // ------------------------------------------------------------------
    {
      name: "finex-bridge",
      cwd: bridgeDir,
      script: "python",
      args: "-m uvicorn mt5_bridge:app --host 0.0.0.0 --port 8787",
      interpreter: "none",
      env: {
        PYTHONUNBUFFERED: "1",
        ...envLocal,
      },
      env_production: {
        PYTHONUNBUFFERED: "1",
        ...envLocal,
      },
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      watch: false,
      max_memory_restart: "500M",
      max_restarts: 10,
      min_uptime: "30s",
      restart_delay: 5000,
      out_file: path.join(logsDir, "bridge-out.log"),
      error_file: path.join(logsDir, "bridge-error.log"),
      merge_logs: true,
      log_date_format: "YYYY-MM-DD HH:mm:ss Z",
      kill_timeout: 8000,
      listen_timeout: 10000,
    },
  ],
};

// Log rotation note:
//   PM2 does not rotate logs by itself. Install the pm2-logrotate module:
//     pm2 install pm2-logrotate
//   Then configure:
//     pm2 set pm2-logrotate:max_size 10M       (10 MB)
//     pm2 set pm2-logrotate:retain 5            (keep 5 rotated files)
//     pm2 set pm2-logrotate:compress true       (gzip rotated logs)
//     pm2 set pm2-logrotate:dateFormat YYYY-MM-DD_HH-mm-ss
//     pm2 set pm2-logrotate:workerInterval 30
//     pm2 set pm2-logrotate:rotateInterval '0 * * * *'  (hourly check)
