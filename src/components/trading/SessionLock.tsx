"use client";

import { useEffect, useState, useCallback } from "react";
import { toast } from "sonner";
import { LockKeyhole, ShieldAlert, AlertTriangle, Loader2, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { extendSession, setLastActivityAt } from "@/lib/session-timeout";

/**
 * Full-screen overlay shown when the session is locked due to inactivity.
 *
 * Unlock factors (cumulative, depending on configuration):
 *  1. Order PIN (4 digits) — when a PIN is set.
 *  2. TOTP 2FA (6 digits)  — when two-factor auth is enabled.
 *
 * Props:
 *  - onUnlock:    called after ALL required factors verify
 *  - forceManual: called when the user clicks "Force unlock" — Providers
 *                  uses this to switch tradingMode to "manual"
 *  - hasPin:      if false, PIN entry is skipped
 */
export interface SessionLockProps {
  open: boolean;
  onUnlock: () => void;
  onForceManual: () => void;
  hasPin?: boolean;
  lockedAt?: number;
  timeoutMin?: number;
}

export function SessionLock({
  open,
  onUnlock,
  onForceManual,
  hasPin,
  lockedAt,
  timeoutMin,
}: SessionLockProps) {
  const [pin, setPin] = useState("");
  const [totp, setTotp] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [twofaEnabled, setTwofaEnabled] = useState(false);

  // Fetch 2FA status each time the overlay opens (cheap GET, keeps config fresh).
  useEffect(() => {
    if (!open) return;
    setPin("");
    setTotp("");
    setError(null);
    setVerifying(false);
    (async () => {
      try {
        const r = await fetch("/api/2fa");
        if (!r.ok) return;
        const data = (await r.json()) as { enabled?: boolean };
        setTwofaEnabled(!!data.enabled);
      } catch {
        // ignore — offline: keep last known state
      }
    })();
  }, [open]);

  const verify = useCallback(async () => {
    if (hasPin && pin.length < 4) {
      setError("Enter your PIN");
      return;
    }
    if (twofaEnabled && totp.length < 6) {
      setError("Enter the 6-digit code from your authenticator");
      return;
    }
    setVerifying(true);
    setError(null);
    try {
      // Factor 1: PIN (skips silently when none is set).
      if (hasPin) {
        const r = await fetch("/api/pin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pin }),
        });
        const data = (await r.json()) as { ok?: boolean; error?: string };
        if (!data.ok) {
          setError(data.error || "Incorrect PIN");
          return;
        }
      }
      // Factor 2: TOTP.
      if (twofaEnabled) {
        const r = await fetch("/api/2fa", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "verify", token: totp }),
        });
        const data = (await r.json()) as { ok?: boolean; error?: string };
        if (!data.ok) {
          setError(data.error || "Kode 2FA tidak valid");
          return;
        }
      }
      // Refresh activity tracker + close overlay
      setLastActivityAt(Date.now());
      extendSession();
      onUnlock();
      toast.success("Session unlocked. Welcome back.");
    } catch {
      setError("Verification failed — try Force unlock");
    } finally {
      setVerifying(false);
    }
  }, [pin, totp, hasPin, twofaEnabled, onUnlock]);

  const forceUnlock = useCallback(() => {
    // Clear the timeout state + switch trading mode to manual (safety)
    setLastActivityAt(Date.now());
    extendSession();
    onForceManual();
    onUnlock();
    toast.warning("Force-unlocked. Trading mode switched to MANUAL for safety.");
  }, [onForceManual, onUnlock]);

  if (!open) return null;

  const lockedSeconds = lockedAt
    ? Math.floor((Date.now() - lockedAt) / 1000)
    : 0;
  const lockedDisplay =
    lockedSeconds < 60
      ? `${lockedSeconds}s`
      : `${Math.floor(lockedSeconds / 60)}m ${lockedSeconds % 60}s`;

  const needAnyFactor = hasPin || twofaEnabled;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-lock-title"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-background/95 backdrop-blur-sm"
    >
      <div className="absolute inset-0" aria-hidden />
      <div className="relative w-full max-w-md mx-4 rounded-xl border border-border bg-card shadow-lg p-6 space-y-5">
        <div className="flex flex-col items-center text-center gap-2">
          <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center">
            <LockKeyhole className="h-6 w-6 text-primary" />
          </div>
          <h2
            id="session-lock-title"
            className="dm-text-lg font-semibold tracking-tight"
          >
            Session locked
          </h2>
          <p className="dm-text-sm text-muted-foreground">
            Session locked due to inactivity
            {timeoutMin ? ` (${timeoutMin} min idle)` : ""}.
            <br />
            {needAnyFactor
              ? `Enter ${[hasPin && "PIN", twofaEnabled && "2FA code"].filter(Boolean).join(" + ")} to resume.`
              : "Use Force unlock to resume."}
          </p>
          {lockedAt ? (
            <p className="dm-text-sm text-muted-foreground/80">
              Locked for <span className="font-mono">{lockedDisplay}</span>
            </p>
          ) : null}
        </div>

        {needAnyFactor ? (
          <div className="space-y-4">
            {hasPin && (
              <div className="space-y-2">
                <p className="dm-text-sm text-muted-foreground text-center flex items-center justify-center gap-1.5">
                  <LockKeyhole className="h-3.5 w-3.5" /> PIN
                </p>
                <div className="flex justify-center">
                  <InputOTP
                    maxLength={4}
                    value={pin}
                    onChange={(v) => {
                      setPin(v);
                      setError(null);
                    }}
                    aria-label="Enter PIN"
                  >
                    <InputOTPGroup>
                      <InputOTPSlot index={0} />
                      <InputOTPSlot index={1} />
                      <InputOTPSlot index={2} />
                      <InputOTPSlot index={3} />
                    </InputOTPGroup>
                  </InputOTP>
                </div>
              </div>
            )}

            {twofaEnabled && (
              <div className="space-y-2">
                <p className="dm-text-sm text-muted-foreground text-center flex items-center justify-center gap-1.5">
                  <Smartphone className="h-3.5 w-3.5" /> Authenticator code (2FA)
                </p>
                <div className="flex justify-center">
                  <InputOTP
                    maxLength={6}
                    value={totp}
                    onChange={(v) => {
                      setTotp(v);
                      setError(null);
                    }}
                    onComplete={() => {
                      if (!hasPin || pin.length === 4) verify();
                    }}
                    aria-label="Enter 2FA code"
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
                </div>
              </div>
            )}

            {error && (
              <p
                className="dm-text-sm text-destructive flex items-center justify-center gap-1"
                role="alert"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                {error}
              </p>
            )}

            <Button
              className="w-full"
              onClick={verify}
              disabled={verifying || (hasPin && pin.length < 4) || (twofaEnabled && totp.length < 6)}
            >
              {verifying ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <LockKeyhole className="h-4 w-4 mr-2" />
              )}
              Unlock
            </Button>
          </div>
        ) : (
          <div className="rounded-md border border-border bg-muted/40 p-3 text-center dm-text-sm text-muted-foreground">
            No PIN or 2FA is configured. Use Force unlock to resume (trading mode
            will switch to MANUAL).
          </div>
        )}

        <div className="pt-2 border-t border-border">
          <Button
            variant="ghost"
            size="sm"
            className="w-full text-muted-foreground hover:text-destructive"
            onClick={forceUnlock}
          >
            <ShieldAlert className="h-4 w-4 mr-2" />
            Force unlock (switch to manual mode)
          </Button>
          <p className="dm-text-sm text-muted-foreground/80 text-center mt-2">
            Force unlock clears the timeout and switches trading to manual
            for safety.
          </p>
        </div>
      </div>
    </div>
  );
}
