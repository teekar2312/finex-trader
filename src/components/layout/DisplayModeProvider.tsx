"use client";

import { useDisplayMode } from "@/hooks/useDisplayMode";
import type { DisplayMode } from "@/types";

/** Thin wrapper that ensures display-mode side-effects run within the tree. */
export function DisplayModeProvider({ children }: { children: React.ReactNode }) {
  useDisplayMode();
  return <>{children}</>;
}

export type { DisplayMode };
