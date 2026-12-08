"use client";

import { ApiKeysForm } from "@/components/settings/ApiKeysForm";
import { AiModelForm } from "@/components/settings/AiModelForm";
import { RiskForm } from "@/components/settings/RiskForm";
import { SessionForm } from "@/components/settings/SessionForm";
import { StrategyForm } from "@/components/settings/StrategyForm";

export function SettingsView() {
  return (
    <div className="space-y-4">
      <ApiKeysForm />
      <AiModelForm />
      <RiskForm />
      <SessionForm />
      <StrategyForm />
    </div>
  );
}
