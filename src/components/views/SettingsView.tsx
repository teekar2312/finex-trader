"use client";

import { ApiKeysForm } from "@/components/settings/ApiKeysForm";
import { AiModelForm } from "@/components/settings/AiModelForm";
import { RiskForm } from "@/components/settings/RiskForm";
import { SessionForm } from "@/components/settings/SessionForm";
import { StrategyForm } from "@/components/settings/StrategyForm";
import { NotificationsForm } from "@/components/settings/NotificationsForm";
import { SecurityForm } from "@/components/settings/SecurityForm";
import { TrailingStopForm } from "@/components/settings/TrailingStopForm";

export function SettingsView() {
  return (
    <div className="space-y-4">
      <ApiKeysForm />
      <AiModelForm />
      <RiskForm />
      <SessionForm />
      <StrategyForm />
      <SecurityForm />
      <TrailingStopForm />
      <NotificationsForm />
    </div>
  );
}
