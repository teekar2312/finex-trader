"use client";

import { useAppStore } from "@/lib/store";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Keyboard } from "lucide-react";

const SHORTCUTS: { keys: string[]; desc: string }[] = [
  { keys: ["B"], desc: "Place BUY order on current symbol" },
  { keys: ["S"], desc: "Place SELL order on current symbol" },
  { keys: ["X"], desc: "Close currently selected position" },
  { keys: ["Shift", "X"], desc: "Close ALL positions (with confirmation)" },
  { keys: ["1"], desc: "Switch to XAUUSD" },
  { keys: ["2"], desc: "Switch to EURUSD" },
  { keys: ["3"], desc: "Switch to GBPUSD" },
  { keys: ["4"], desc: "Switch to USDJPY" },
  { keys: ["M"], desc: "Cycle trading mode (manual → semi-auto → full-auto)" },
  { keys: ["D"], desc: "Cycle display mode (compact → dense → minimal)" },
  { keys: ["?"], desc: "Show this help overlay" },
  { keys: ["Esc"], desc: "Close any open dialog" },
];

export function HotkeysHelp() {
  const open = useAppStore((s) => s.hotkeysOpen);
  const setOpen = useAppStore((s) => s.setHotkeysOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Keyboard className="h-5 w-5 text-primary" /> Keyboard Shortcuts
          </DialogTitle>
          <DialogDescription>
            Hotkeys are disabled while typing in inputs/textareas/selects. Press <kbd className="font-mono">Esc</kbd> to close this dialog.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          {SHORTCUTS.map((s, i) => (
            <div key={i} className="flex items-center justify-between rounded-md border border-border px-3 py-1.5">
              <span className="dm-text-sm">{s.desc}</span>
              <div className="flex items-center gap-1">
                {s.keys.map((k, j) => (
                  <kbd key={j} className="font-mono dm-text-sm rounded border border-border bg-muted px-1.5 py-0.5">
                    {k}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>
        <Card className="mt-2 bg-muted/30">
          <CardContent className="dm-text-sm text-muted-foreground pt-3">
            Tip: click a position row to select it (highlighted), then press <kbd className="font-mono rounded border border-border bg-muted px-1">X</kbd> to close it.
          </CardContent>
        </Card>
        <Badge variant="outline" className="self-start text-muted-foreground">FINEX Trader</Badge>
      </DialogContent>
    </Dialog>
  );
}
