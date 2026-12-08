"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { OctagonAlert, AlertTriangle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import type { KillSwitchState } from "@/types";

/**
 * Kill Switch — emergency button.
 *
 * Behaviour:
 *  - First click: shows "Hold 3s to activate". User must hold the button for
 *    3 seconds (mouse/touch down). A progress ring fills.
 *  - On 3s hold complete: opens an AlertDialog asking for a reason.
 *  - On confirm: POST /api/kill-switch { action: "activate", reason }.
 *  - When active: button shows "KILL ACTIVE — click to release" with pulsing
 *    red. Clicking opens AlertDialog → POST { action: "release" }.
 *  - Polls GET /api/kill-switch every 5s to sync external state changes.
 *
 * When active, all order buttons across the app should disable themselves
 * by reading the `kill-switch` query (see OrderForm).
 */
export function KillSwitch() {
  const qc = useQueryClient();
  const [holding, setHolding] = useState(false);
  const [holdPct, setHoldPct] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reason, setReason] = useState("");
  const holdTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const holdStart = useRef<number>(0);

  const q = useQuery<KillSwitchState>({
    queryKey: ["kill-switch"],
    queryFn: async () => {
      try {
        const res = await fetch("/api/kill-switch");
        if (!res.ok) return { active: false };
        const data = (await res.json()) as Partial<KillSwitchState>;
        return { active: !!data.active, reason: data.reason ?? null, activatedAt: data.activatedAt ?? null };
      } catch {
        return { active: false };
      }
    },
    refetchInterval: 5000,
  });

  const active = !!q.data?.active;

  useEffect(() => {
    return () => {
      if (holdTimer.current) clearInterval(holdTimer.current);
    };
  }, []);

  const startHold = () => {
    if (active) {
      setConfirmOpen(true);
      return;
    }
    setHolding(true);
    setHoldPct(0);
    holdStart.current = Date.now();
    holdTimer.current = setInterval(() => {
      const elapsed = Date.now() - holdStart.current;
      const pct = Math.min(100, (elapsed / 3000) * 100);
      setHoldPct(pct);
      if (pct >= 100) {
        if (holdTimer.current) clearInterval(holdTimer.current);
        holdTimer.current = null;
        setHolding(false);
        setHoldPct(0);
        setConfirmOpen(true);
      }
    }, 60);
  };

  const cancelHold = () => {
    if (holdTimer.current) clearInterval(holdTimer.current);
    holdTimer.current = null;
    setHolding(false);
    setHoldPct(0);
  };

  const submit = async (action: "activate" | "release") => {
    setConfirmOpen(false);
    const t = toast.loading(action === "activate" ? "Activating KILL SWITCH..." : "Releasing kill switch...");
    try {
      const res = await fetch("/api/kill-switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "activate" ? { action, reason } : { action }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.ok || data.active !== undefined) {
        toast.success(action === "activate" ? "KILL SWITCH ACTIVE — all trading frozen" : "Kill switch released", { id: t });
        setReason("");
      } else {
        toast.error(data.error || "Failed", { id: t });
      }
      qc.invalidateQueries({ queryKey: ["kill-switch"] });
    } catch {
      toast.error("Request failed", { id: t });
    }
  };

  return (
    <>
      <div className="flex items-stretch">
        <button
          type="button"
          data-hotkey="kill-switch"
          onMouseDown={startHold}
          onMouseUp={cancelHold}
          onMouseLeave={cancelHold}
          onTouchStart={(e) => { e.preventDefault(); startHold(); }}
          onTouchEnd={cancelHold}
          disabled={q.isLoading}
          className={cn(
            "relative w-full overflow-hidden rounded-md border-2 px-4 py-3 font-semibold transition-colors select-none touch-none",
            "flex items-center justify-center gap-2",
            active
              ? "border-destructive bg-destructive text-white animate-pulse"
              : "border-destructive/60 bg-destructive/5 text-destructive hover:bg-destructive/10"
          )}
          aria-label={active ? "Release kill switch" : "Activate kill switch (hold 3s)"}
        >
          {/* Hold progress overlay */}
          {!active && holding && (
            <span
              className="absolute left-0 top-0 bottom-0 bg-destructive/30"
              style={{ width: `${holdPct}%` }}
              aria-hidden
            />
          )}
          {active ? (
            <><OctagonAlert className="h-5 w-5" /> KILL ACTIVE — click to release</>
          ) : holding ? (
            <><AlertTriangle className="h-5 w-5" /> Hold 3s to activate ({Math.round(holdPct)}%)</>
          ) : (
            <><OctagonAlert className="h-5 w-5" /> KILL SWITCH</>
          )}
        </button>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <OctagonAlert className="h-5 w-5" />
              {active ? "Release Kill Switch?" : "Activate KILL SWITCH?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {active ? (
                <>This will re-enable trading. New orders will be allowed again.</>
              ) : (
                <>
                  This will <strong className="text-destructive">freeze all trading immediately</strong>:
                  no new orders can be placed, no AI auto-execution. Open positions are NOT auto-closed.
                  Use this when you suspect a runaway algo or want to stop trading now.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {!active && (
            <div className="space-y-1">
              <Label htmlFor="ks-reason" className="dm-text-sm">Reason (optional)</Label>
              <Input
                id="ks-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. unexpected market crash, algo bug, news event"
                className="h-9"
              />
            </div>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel><X className="h-4 w-4 mr-1" /> Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={cn(active ? "" : "bg-destructive text-white hover:bg-destructive/90")}
              onClick={() => submit(active ? "release" : "activate")}
            >
              {active ? "Release" : "Activate Kill Switch"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** Compact pill for the Topbar — shows status + quick click to open full dialog in dashboard. */
export function KillSwitchPill() {
  const q = useQuery<KillSwitchState>({
    queryKey: ["kill-switch"],
    queryFn: async () => {
      try {
        const res = await fetch("/api/kill-switch");
        if (!res.ok) return { active: false };
        const data = (await res.json()) as Partial<KillSwitchState>;
        return { active: !!data.active, reason: data.reason ?? null };
      } catch {
        return { active: false };
      }
    },
    refetchInterval: 5000,
  });

  if (!q.data?.active) {
    return (
      <Badge
        variant="outline"
        className="gap-1 border-destructive/40 bg-destructive/5 text-destructive"
        title="Click KILL SWITCH on dashboard to activate"
      >
        <OctagonAlert className="h-3 w-3" /> Kill
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="gap-1 border-destructive bg-destructive text-white animate-pulse"
    >
      <OctagonAlert className="h-3 w-3" /> KILL ACTIVE
    </Badge>
  );
}
