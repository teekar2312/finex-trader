"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Loader2, Save, KeyRound, ShieldCheck, Trash2, Lock, Smartphone } from "lucide-react";
import { useSettings } from "@/hooks/useSettings";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "@/components/ui/input-otp";

export function SecurityForm() {
  const { settings, save } = useSettings();
  const [busy, setBusy] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const [hasPin, setHasPin] = useState(false);
  const [pin, setPin] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");

  const [rateLimit, setRateLimit] = useState(true);
  const [maxPerMin, setMaxPerMin] = useState(10);
  const [sessionTimeout, setSessionTimeout] = useState(15);
  const [confirmOrders, setConfirmOrders] = useState(true);

  const [synced, setSynced] = useState(false);
  if (settings && !synced) {
    setRateLimit(settings.rateLimitEnabled ?? true);
    setMaxPerMin(settings.maxOrdersPerMinute ?? 10);
    setSessionTimeout(settings.sessionTimeoutMin ?? 15);
    setConfirmOrders(settings.confirmOrders !== false); // default true
    setSynced(true);
  }

  // ---- 2FA (TOTP) state ----
  const [twofaEnabled, setTwofaEnabled] = useState(false);
  const [twofaSetup, setTwofaSetup] = useState<{ secret: string; otpauth: string; qrSvg: string } | null>(null);
  const [twofaToken, setTwofaToken] = useState("");
  const [twofaBusy, setTwofaBusy] = useState(false);

  const refresh2fa = async () => {
    try {
      const r = await fetch("/api/2fa");
      if (!r.ok) return;
      const data = (await r.json()) as { enabled?: boolean };
      setTwofaEnabled(!!data.enabled);
      if (data.enabled) setTwofaSetup(null);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    refresh2fa();
  }, []);

  const start2fa = async () => {
    setTwofaBusy(true);
    const t = toast.loading("Generating 2FA secret...");
    try {
      const r = await fetch("/api/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "setup" }),
      });
      const data = await r.json();
      if (data.ok) {
        setTwofaSetup({ secret: data.secret, otpauth: data.otpauth, qrSvg: data.qrSvg });
        setTwofaToken("");
        toast.success("Scan QR dengan aplikasi authenticator Anda", { id: t });
      } else {
        toast.error(data.error || "Failed", { id: t });
      }
    } catch {
      toast.error("Request failed", { id: t });
    } finally {
      setTwofaBusy(false);
    }
  };

  const confirm2fa = async () => {
    if (twofaToken.length !== 6) {
      toast.error("Masukkan 6 digit kode dari authenticator");
      return;
    }
    setTwofaBusy(true);
    const t = toast.loading("Verifying token...");
    try {
      const r = await fetch("/api/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm", token: twofaToken }),
      });
      const data = await r.json();
      if (data.ok) {
        toast.success("2FA aktif — unlock sesi sekarang memerlukan kode TOTP", { id: t });
        setTwofaSetup(null);
        setTwofaToken("");
        await refresh2fa();
      } else {
        toast.error(data.error || "Token salah", { id: t });
      }
    } catch {
      toast.error("Request failed", { id: t });
    } finally {
      setTwofaBusy(false);
    }
  };

  const disable2fa = async () => {
    if (twofaToken.length !== 6) {
      toast.error("Masukkan kode authenticator untuk menonaktifkan 2FA");
      return;
    }
    if (!confirm("Disable 2FA? Session unlock will only require the PIN.")) return;
    setTwofaBusy(true);
    const t = toast.loading("Disabling 2FA...");
    try {
      const r = await fetch("/api/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "disable", token: twofaToken }),
      });
      const data = await r.json();
      if (data.ok) {
        toast.success("2FA dinonaktifkan", { id: t });
        setTwofaToken("");
        await refresh2fa();
      } else {
        toast.error(data.error || "Kode tidak valid", { id: t });
      }
    } catch {
      toast.error("Request failed", { id: t });
    } finally {
      setTwofaBusy(false);
    }
  };

  const cancel2fa = async () => {
    await fetch("/api/2fa", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel" }),
    }).catch(() => {});
    setTwofaSetup(null);
    setTwofaToken("");
  };

  // Check PIN status
  useEffect(() => {
    (async () => {
      try {
        const r = await fetch("/api/pin");
        if (!r.ok) return;
        const data = (await r.json()) as { hasPin: boolean };
        setHasPin(data.hasPin);
      } catch {
        // ignore
      }
    })();
  }, []);

  const setPinFn = async () => {
    if (pin.length !== 4 || !/^\d{4}$/.test(pin)) {
      toast.error("PIN must be 4 digits");
      return;
    }
    if (pin !== pinConfirm) {
      toast.error("PINs do not match");
      return;
    }
    setPinBusy(true);
    const t = toast.loading("Saving PIN...");
    try {
      const r = await fetch("/api/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const data = await r.json();
      if (data.ok) {
        toast.success("PIN set", { id: t });
        setHasPin(true);
        setPin("");
        setPinConfirm("");
      } else {
        toast.error(data.error || "Failed", { id: t });
      }
    } catch {
      toast.error("Request failed", { id: t });
    } finally {
      setPinBusy(false);
    }
  };

  const removePin = async () => {
    if (!confirm("Remove PIN? Order execution will no longer require a PIN.")) return;
    // The DELETE endpoint requires the current PIN as proof of ownership.
    const pin = prompt("Enter your current PIN to confirm removal:") ?? "";
    if (!pin) {
      toast.error("PIN is required to remove it");
      return;
    }
    setPinBusy(true);
    const t = toast.loading("Removing PIN...");
    try {
      const r = await fetch("/api/pin", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const data = await r.json();
      if (data.ok) {
        toast.success("PIN removed", { id: t });
        setHasPin(false);
      } else {
        toast.error(data.error || "Failed", { id: t });
      }
    } catch {
      toast.error("Request failed", { id: t });
    } finally {
      setPinBusy(false);
    }
  };

  const submit = async () => {
    setBusy(true);
    try {
      const res = await save({
        rateLimitEnabled: rateLimit,
        maxOrdersPerMinute: maxPerMin,
        sessionTimeoutMin: sessionTimeout,
        confirmOrders,
      });
      if (res.ok) toast.success("Security settings saved");
      else toast.error(res.error || "Save failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="dm-text-lg flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-primary" /> Security
        </CardTitle>
        <CardDescription>PIN for order execution, rate-limiting, session timeout, and confirmation dialog.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* PIN section */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="dm-text-base flex items-center gap-1.5">
              <KeyRound className="h-4 w-4 text-primary" /> Order PIN (4-digit)
            </Label>
            {hasPin ? (
              <Badge variant="outline" className="border-success/40 text-success bg-success/10">PIN set</Badge>
            ) : (
              <Badge variant="outline" className="text-muted-foreground">No PIN</Badge>
            )}
          </div>
          {hasPin ? (
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={removePin} disabled={pinBusy} className="text-destructive">
                <Trash2 className="h-3.5 w-3.5 mr-1" /> Remove PIN
              </Button>
              <Button variant="outline" size="sm" onClick={() => { setHasPin(false); setPin(""); setPinConfirm(""); }} disabled={pinBusy}>
                <Lock className="h-3.5 w-3.5 mr-1" /> Change PIN
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 items-end">
              <div className="space-y-1">
                <Label className="dm-text-sm">New PIN</Label>
                <Input
                  inputMode="numeric"
                  pattern="\d{4}"
                  maxLength={4}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  placeholder="••••"
                  className="h-9 font-mono tracking-widest text-center"
                />
              </div>
              <div className="space-y-1">
                <Label className="dm-text-sm">Confirm PIN</Label>
                <Input
                  inputMode="numeric"
                  pattern="\d{4}"
                  maxLength={4}
                  value={pinConfirm}
                  onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  placeholder="••••"
                  className="h-9 font-mono tracking-widest text-center"
                />
              </div>
              <Button onClick={setPinFn} disabled={pinBusy} size="sm">
                {pinBusy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                Set PIN
              </Button>
            </div>
          )}
          <p className="dm-text-sm text-muted-foreground leading-snug">
            When a PIN is set, every order requires a 4-digit PIN entry in the confirmation dialog. Stored as a bcrypt hash.
          </p>
        </div>

        {/* 2FA (TOTP) section */}
        <div className="space-y-2 pt-2 border-t border-border">
          <div className="flex items-center justify-between">
            <Label className="dm-text-base flex items-center gap-1.5">
              <Smartphone className="h-4 w-4 text-primary" /> Two-Factor Authentication (TOTP)
            </Label>
            {twofaEnabled ? (
              <Badge variant="outline" className="border-success/40 text-success bg-success/10">Aktif</Badge>
            ) : (
              <Badge variant="outline" className="text-muted-foreground">Nonaktif</Badge>
            )}
          </div>

          {twofaEnabled ? (
            <div className="space-y-2">
              <p className="dm-text-sm text-muted-foreground leading-snug">
                Unlock sesi (setelah idle timeout) memerlukan PIN + kode 6-digit dari aplikasi authenticator Anda (Google Authenticator, Authy, dll). Order tetap dilindungi PIN.
              </p>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <InputOTP
                  maxLength={6}
                  value={twofaToken}
                  onChange={(v) => setTwofaToken(v)}
                  aria-label="2FA token"
                >
                  <InputOTPGroup>
                    <InputOTPSlot index={0} />
                    <InputOTPSlot index={1} />
                    <InputOTPSlot index={2} />
                  </InputOTPGroup>
                  <InputOTPSeparator />
                  <InputOTPGroup>
                    <InputOTPSlot index={3} />
                    <InputOTPSlot index={4} />
                    <InputOTPSlot index={5} />
                  </InputOTPGroup>
                </InputOTP>
                <Button variant="outline" size="sm" onClick={disable2fa} disabled={twofaBusy} className="text-destructive">
                  {twofaBusy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Trash2 className="h-4 w-4 mr-2" />}
                  Nonaktifkan 2FA
                </Button>
              </div>
            </div>
          ) : twofaSetup ? (
            <div className="space-y-3 rounded-md border border-border p-3">
              <p className="dm-text-sm text-muted-foreground leading-snug">
                1. Scan QR di bawah dengan aplikasi authenticator Anda (Google Authenticator / Authy / Microsoft Authenticator).
                2. Masukkan kode 6-digit yang muncul untuk mengaktifkan.
              </p>
              <div className="flex justify-center bg-white rounded-md p-2 w-fit mx-auto" dangerouslySetInnerHTML={{ __html: twofaSetup.qrSvg }} />
              <div className="space-y-1">
                <p className="dm-text-xs text-muted-foreground">Tidak bisa scan? Masukkan kunci manual (base32):</p>
                <div className="flex items-center gap-2">
                  <code className="font-mono dm-text-sm break-all bg-muted/50 rounded px-2 py-1 flex-1">{twofaSetup.secret}</code>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      navigator.clipboard.writeText(twofaSetup.secret).then(
                        () => toast.success("Kunci disalin"),
                        () => toast.error("Gagal menyalin")
                      );
                    }}
                  >
                    Copy
                  </Button>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <InputOTP
                  maxLength={6}
                  value={twofaToken}
                  onChange={(v) => setTwofaToken(v)}
                  aria-label="Confirm 2FA token"
                >
                  <InputOTPGroup>
                    <InputOTPSlot index={0} />
                    <InputOTPSlot index={1} />
                    <InputOTPSlot index={2} />
                  </InputOTPGroup>
                  <InputOTPSeparator />
                  <InputOTPGroup>
                    <InputOTPSlot index={3} />
                    <InputOTPSlot index={4} />
                    <InputOTPSlot index={5} />
                  </InputOTPGroup>
                </InputOTP>
                <Button size="sm" onClick={confirm2fa} disabled={twofaBusy}>
                  {twofaBusy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <ShieldCheck className="h-4 w-4 mr-2" />}
                  Aktifkan 2FA
                </Button>
                <Button variant="ghost" size="sm" onClick={cancel2fa} disabled={twofaBusy}>
                  Batal
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="dm-text-sm text-muted-foreground leading-snug">
                Tambahkan lapisan kedua untuk unlock sesi: kode 6-digit berbasis waktu (TOTP) dari aplikasi authenticator di ponsel Anda. Secret disimpan terenkripsi (AES-256-GCM).
              </p>
              <Button variant="outline" size="sm" onClick={start2fa} disabled={twofaBusy} className="gap-2">
                {twofaBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Smartphone className="h-4 w-4" />}
                Aktifkan 2FA (TOTP)
              </Button>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between rounded-md border border-border p-3">
            <div>
              <Label className="dm-text-base">Order confirmation dialog</Label>
              <p className="dm-text-sm text-muted-foreground">Require explicit confirmation with full order details before sending any order to MT5.</p>
            </div>
            <Switch checked={confirmOrders} onCheckedChange={setConfirmOrders} />
          </div>

          <div className="flex items-center justify-between rounded-md border border-border p-3">
            <div>
              <Label className="dm-text-base">Rate limiting</Label>
              <p className="dm-text-sm text-muted-foreground">Limit the number of orders per minute to prevent runaway algos.</p>
            </div>
            <Switch checked={rateLimit} onCheckedChange={setRateLimit} />
          </div>

          {rateLimit && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-1">
              <div className="space-y-1">
                <Label className="dm-text-sm">Max orders per minute</Label>
                <Input type="number" value={maxPerMin} min={1} step={1} onChange={(e) => setMaxPerMin(Number(e.target.value))} className="h-9 font-mono dm-text-sm" />
              </div>
            </div>
          )}

          <div className="flex items-center justify-between rounded-md border border-border p-3">
            <div>
              <Label className="dm-text-base">Session timeout (idle lock)</Label>
              <p className="dm-text-sm text-muted-foreground">Auto-lock the trading UI after N minutes of inactivity. 0 = disabled.</p>
            </div>
            <Input
              type="number"
              value={sessionTimeout}
              min={0}
              step={5}
              onChange={(e) => setSessionTimeout(Number(e.target.value))}
              className="h-9 w-24 font-mono dm-text-sm"
            />
          </div>
        </div>

        <Button onClick={submit} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
          Save Security Settings
        </Button>
      </CardContent>
    </Card>
  );
}
