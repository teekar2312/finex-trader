"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Settings } from "@/types";

export function useSettings() {
  const qc = useQueryClient();
  const q = useQuery<Settings>({
    queryKey: ["settings"],
    queryFn: async () => (await fetch("/api/settings")).json() as Promise<Settings>,
  });
  const save = async (patch: Partial<Settings>) => {
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    qc.invalidateQueries({ queryKey: ["settings"] });
    return data;
  };
  return { settings: q.data, loading: q.isLoading, save, refetch: q.refetch };
}
