"use client";

import { useQuery } from "@tanstack/react-query";
import type { SessionState } from "@/types";

export function useSession() {
  return useQuery<SessionState>({
    queryKey: ["session-current"],
    queryFn: async () => {
      const res = await fetch("/api/session/current");
      if (!res.ok) throw new Error("session fetch failed");
      const data = (await res.json()) as SessionState;
      // revive dates
      return {
        ...data,
        nowUtc: new Date(data.nowUtc),
        nowJakarta: new Date(data.nowJakarta),
        nextSession: data.nextSession
          ? { ...data.nextSession, opensAtUtc: new Date(data.nextSession.opensAtUtc) }
          : null,
      };
    },
    refetchInterval: 30000,
  });
}
