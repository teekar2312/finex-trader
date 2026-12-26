// End-to-end smoke test for the 2FA TOTP flow against the production server.
const BASE = "http://127.0.0.1:3100";

async function j(method, path, body) {
  const r = await fetch(BASE + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}

// Minimal TOTP (RFC 6238, SHA-1) to generate valid codes client-side.
const crypto = await import("node:crypto");
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32decode(s) {
  let bits = 0, value = 0; const bytes = [];
  for (const ch of s.toUpperCase().replace(/[\s-=]/g, "")) {
    const idx = B32.indexOf(ch);
    if (idx === -1) throw new Error("bad char " + ch);
    value = (value << 5) | idx; bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return Buffer.from(bytes);
}
function totp(secret) {
  const counter = Math.floor(Date.now() / 1000 / 30);
  const msg = Buffer.alloc(8);
  msg.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  msg.writeUInt32BE(counter % 0x100000000, 4);
  const digest = crypto.createHmac("sha1", b32decode(secret)).update(msg).digest();
  const off = digest[digest.length - 1] & 0x0f;
  const code = ((digest[off] & 0x7f) << 24) | ((digest[off + 1] & 0xff) << 16) | ((digest[off + 2] & 0xff) << 8) | (digest[off + 3] & 0xff);
  return String(code % 1e6).padStart(6, "0");
}

let fails = 0;
function check(name, cond, extra = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${extra ? " — " + extra : ""}`);
  if (!cond) fails++;
}

// 1. Initial status
let r = await j("GET", "/api/2fa");
check("GET status 200", r.status === 200, JSON.stringify(r.data));
check("initially disabled", r.data.enabled === false);

// 2. Setup -> secret + QR
r = await j("POST", "/api/2fa", { action: "setup" });
check("setup 200", r.status === 200);
check("secret is 32-char base32", typeof r.data.secret === "string" && /^[A-Z2-7]{32}$/.test(r.data.secret));
check("otpauth URI present", typeof r.data.otpauth === "string" && r.data.otpauth.startsWith("otpauth://totp/"));
check("QR SVG present", typeof r.data.qrSvg === "string" && r.data.qrSvg.includes("<svg"));
const secret = r.data.secret;

// 3. Wrong token rejected
r = await j("POST", "/api/2fa", { action: "confirm", token: "000001" });
check("wrong confirm token rejected", r.status === 403, JSON.stringify(r.data));

// 4. Correct token activates
r = await j("POST", "/api/2fa", { action: "confirm", token: totp(secret) });
check("correct token activates 2FA", r.status === 200 && r.data.enabled === true, JSON.stringify(r.data));

// 5. Status now enabled
r = await j("GET", "/api/2fa");
check("status shows enabled", r.data.enabled === true);

// 6. Verify with fresh code
r = await j("POST", "/api/2fa", { action: "verify", token: totp(secret) });
check("verify accepts live code", r.status === 200 && r.data.verified === true);

// 7. Wrong verify rejected
r = await j("POST", "/api/2fa", { action: "verify", token: "999999" });
check("verify rejects wrong code", r.status === 403);

// 8. Disable with valid code
r = await j("POST", "/api/2fa", { action: "disable", token: totp(secret) });
check("disable with valid code", r.status === 200 && r.data.enabled === false);

// 9. Status back to disabled
r = await j("GET", "/api/2fa");
check("status shows disabled again", r.data.enabled === false);

// 10. Bad action
r = await j("POST", "/api/2fa", { action: "nope" });
check("unknown action -> 400", r.status === 400);

console.log(fails === 0 ? "\nALL 2FA SMOKE TESTS PASSED" : `\n${fails} FAILURES`);
process.exit(fails === 0 ? 0 : 1);
