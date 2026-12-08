"use client";

import { useEffect, useState, useCallback } from "react";
import { toast } from "sonner";
import { LockKeyhole, ShieldAlert, AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { extendSession, setLastActivityAt } from "@/lib/session-timeout";

/**
 * Full-screen overlay shown when the session is locked due to inactivity.
 *
 * Props:
 *  - onUnlock:    called after PIN verification succeeds (or force-unlock)
 *  - forceManual: called when the user clicks "Force unlock" — Providers
 *                  uses this to switch tradingMode to "manual"
 *  - hasPin:      if false, only the "Force unlock" button is shown (no PIN entry)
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
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset PIN entry each time the overlay opens
  useEffect(() => {
    if (open) {
      setPin("");
      setError(null);
      setVerifying(false);
    }
  }, [open]);

  const verify = useCallback(async () => {
    if (!pin) {
      setError("Enter your PIN");
      return;
    }
    setVerifying(true);
    setError(null);
    try {
      const r = await fetch("/api/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const data = (await r.json()) as { ok?: boolean; error?: string };
      if (data.ok) {
        // Refresh activity tracker + close overlay
        setLastActivityAt(Date.now());
        extendSession();
        onUnlock();
        toast.success("Session unlocked. Welcome back.");
      } else {
        setError(data.error || "Incorrect PIN");
      }
    } catch {
      setError("PIN verification failed — try Force unlock");
    } finally {
      setVerifying(false);
    }
  }, [pin, onUnlock]);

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
            Enter PIN to resume.
          </p>
          {lockedAt ? (
            <p className="dm-text-sm text-muted-foreground/80">
              Locked for <span className="font-mono">{lockedDisplay}</span>
            </p>
          ) : null}
        </div>

        {hasPin ? (
          <div className="space-y-3">
            <div className="flex justify-center">
              <InputOTP
                maxLength={4}
                value={pin}
                onChange={(v) => {
                  setPin(v);
                  setError(null);
                }}
                onComplete={() => verify()}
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
              disabled={verifying || pin.length < 4}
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
            No PIN is configured. Use Force unlock to resume (trading mode will
            switch to MANUAL).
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
