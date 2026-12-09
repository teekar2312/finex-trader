"use client";

import { useQuery } from "@tanstack/react-query";
import type { KillSwitchState } from "@/types";

/**
 * Read the kill-switch state. Used by order-related UI to disable buttons
 * when the kill switch is active.
 */
export function useKillSwitch(): { active: boolean; loading: boolean } {
  const q = useQuery<KillSwitchState>({
    queryKey: ["kill-switch"],
    queryFn: async () => {
      try {
        const res = await fetch("/api/kill-switch");
        if (!res.ok) return { active: false };
        const data = (await res.json()) as Partial<KillSwitchState>;
        return { active: !!data.active };
      } catch {
        return { active: false };
      }
    },
    refetchInterval: 5000,
  });
  return { active: !!q.data?.active, loading: q.isLoading };
}
