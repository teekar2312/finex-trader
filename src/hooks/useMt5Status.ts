"use client";

import { useQuery } from "@tanstack/react-query";

export interface Mt5StatusData {
  bridgeRunning: boolean;
  reachable: boolean;
  mt5Installed: boolean;
  mt5Running: boolean;
  connected: boolean;
  terminal?: unknown;
  login?: number | null;
  server?: string | null;
  version?: string | null;
  error?: string | null;
}

export function useMt5Status() {
  return useQuery<Mt5StatusData>({
    queryKey: ["mt5-status"],
    queryFn: async () => {
      const res = await fetch("/api/mt5/status");
      if (!res.ok) throw new Error("status fetch failed");
      return (await res.json()) as Mt5StatusData;
    },
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  });
}
