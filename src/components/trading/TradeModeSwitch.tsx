"use client";

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Label } from "@/components/ui/label";
import { useAppStore } from "@/lib/store";
import type { TradingMode } from "@/types";
import { cn } from "@/lib/utils";

export function TradeModeSwitch() {
  const tradingMode = useAppStore((s) => s.tradingMode);
  const setTradingMode = useAppStore((s) => s.setTradingMode);
  return (
    <div className="flex items-center gap-2">
      <Label className="dm-text-sm text-muted-foreground">Mode:</Label>
      <ToggleGroup
        type="single"
        value={tradingMode}
        onValueChange={(v) => v && setTradingMode(v as TradingMode)}
        className="rounded-md border border-border"
      >
        <ToggleGroupItem value="manual" className={cn("dm-text-sm px-3 py-1", tradingMode === "manual" && "bg-primary text-primary-foreground")}>Manual</ToggleGroupItem>
        <ToggleGroupItem value="semi-auto" className={cn("dm-text-sm px-3 py-1", tradingMode === "semi-auto" && "bg-primary text-primary-foreground")}>Semi-Auto</ToggleGroupItem>
        <ToggleGroupItem value="full-auto" className={cn("dm-text-sm px-3 py-1", tradingMode === "full-auto" && "bg-primary text-primary-foreground")}>Full-Auto</ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}
