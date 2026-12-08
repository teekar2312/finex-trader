"use client";

import { PriceAlerts } from "@/components/trading/PriceAlerts";
import { NewsCalendar } from "@/components/trading/NewsCalendar";
import { LatencyCard } from "@/components/trading/LatencyCard";

export function AlertsView() {
  return (
    <div className="space-y-4">
      <PriceAlerts />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <NewsCalendar limit={25} />
        <LatencyCard />
      </div>
    </div>
  );
}
