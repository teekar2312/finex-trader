"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Save } from "lucide-react";
import { useSettings } from "@/hooks/useSettings";

export function ApiKeysForm() {
  const { settings, save } = useSettings();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    mt5BridgeUrl: settings?.mt5BridgeUrl ?? "",
    mt5Login: settings?.mt5Login ?? "",
    mt5Password: settings?.mt5Password ?? "",
    mt5Server: settings?.mt5Server ?? "",
    mt5Path: settings?.mt5Path ?? "",
    groqApiKey: settings?.groqApiKey ?? "",
    ollamaUrl: settings?.ollamaUrl ?? "",
    tiingoToken: settings?.tiingoToken ?? "",
  });

  // sync once when settings load
  const [synced, setSynced] = useState(false);
  if (settings && !synced) {
    setForm({
      mt5BridgeUrl: settings.mt5BridgeUrl,
      mt5Login: settings.mt5Login,
      mt5Password: settings.mt5Password,
      mt5Server: settings.mt5Server,
      mt5Path: settings.mt5Path,
      groqApiKey: settings.groqApiKey,
      ollamaUrl: settings.ollamaUrl,
      tiingoToken: settings.tiingoToken,
    });
    setSynced(true);
  }

  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    setBusy(true);
    try {
      const res = await save(form);
      if (res.ok) toast.success("API keys & credentials saved (secrets encrypted)");
      else toast.error(res.error || "Save failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="dm-text-lg">API Keys & MT5 Credentials</CardTitle>
        <CardDescription>Secrets are AES-256 encrypted before storage. Masked values are kept as-is when not changed.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Section title="MT5 Bridge (Windows)">
          <Grid>
            <Field label="Bridge URL" value={form.mt5BridgeUrl} onChange={(v) => set("mt5BridgeUrl", v)} placeholder="http://localhost:8787" />
            <Field label="MT5 Login" value={form.mt5Login} onChange={(v) => set("mt5Login", v)} placeholder="your FINEX login" />
            <Field label="MT5 Password" value={form.mt5Password} onChange={(v) => set("mt5Password", v)} placeholder="•••• (leave to keep)" type="password" />
            <Field label="MT5 Server" value={form.mt5Server} onChange={(v) => set("mt5Server", v)} placeholder="Finex-indo" />
          </Grid>
          <Field label="MT5 terminal64.exe path (Windows)" value={form.mt5Path} onChange={(v) => set("mt5Path", v)} placeholder="C:\\Program Files\\Finex Indonesia MT5\\terminal64.exe" />
        </Section>

        <Section title="AI Providers">
          <Grid>
            <Field label="Groq API Key" value={form.groqApiKey} onChange={(v) => set("groqApiKey", v)} placeholder="gsk_..." type="password" />
            <Field label="Ollama URL" value={form.ollamaUrl} onChange={(v) => set("ollamaUrl", v)} placeholder="http://localhost:11434" />
          </Grid>
        </Section>

        <Section title="News">
          <Field label="Tiingo API Token" value={form.tiingoToken} onChange={(v) => set("tiingoToken", v)} placeholder="your-tiingo-token" type="password" />
        </Section>

        <Button onClick={submit} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
          Save Credentials
        </Button>
      </CardContent>
    </Card>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <h4 className="dm-text-sm font-medium text-muted-foreground uppercase tracking-wide">{title}</h4>
      <div className="space-y-3">{children}</div>
    </div>
  );
}
function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{children}</div>;
}
function Field({ label, value, onChange, placeholder, type = "text" }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string }) {
  return (
    <div className="space-y-1">
      <Label className="dm-text-sm">{label}</Label>
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} type={type} className="h-9 font-mono dm-text-sm" />
    </div>
  );
}
