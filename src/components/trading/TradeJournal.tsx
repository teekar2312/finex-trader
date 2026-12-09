"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Save, Star, X } from "lucide-react";
import { toast } from "sonner";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { TradeJournalRow } from "@/types";

const EMOTIONS = [
  { id: "disciplined", label: "Disciplined" },
  { id: "fomo", label: "FOMO" },
  { id: "revenge", label: "Revenge" },
  { id: "patient", label: "Patient" },
  { id: "greedy", label: "Greedy" },
  { id: "fearful", label: "Fearful" },
] as const;

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  ticket: number | null;
  symbol: string;
}

export function TradeJournal({ open, onOpenChange, ticket, symbol }: Props) {
  const qc = useQueryClient();
  const [setup, setSetup] = useState("");
  const [emotion, setEmotion] = useState<(typeof EMOTIONS)[number]["id"]>("disciplined");
  const [lessons, setLessons] = useState("");
  const [tags, setTags] = useState("");
  const [rating, setRating] = useState(0);
  const [busy, setBusy] = useState(false);

  // Load existing journal entry when ticket changes
  useEffect(() => {
    if (!open || !ticket) return;
    setSetup("");
    setEmotion("disciplined");
    setLessons("");
    setTags("");
    setRating(0);
    (async () => {
      try {
        const r = await fetch(`/api/trades/journal?ticket=${ticket}`);
        if (!r.ok) return;
        const data = (await r.json()) as { journal?: TradeJournalRow & { notes?: string } };
        if (data.journal) {
          setSetup(data.journal.setup ?? "");
          setEmotion((data.journal.emotion as typeof emotion) ?? "disciplined");
          setLessons(data.journal.lessons ?? "");
          setTags(data.journal.tags ?? "");
          setRating(data.journal.rating ?? 0);
        }
      } catch {
        // ignore
      }
    })();
  }, [open, ticket]);

  const save = async () => {
    if (!ticket) return;
    setBusy(true);
    const t = toast.loading("Saving journal entry...");
    try {
      const res = await fetch("/api/trades/journal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticket,
          symbol,
          setup,
          emotion,
          lessons,
          tags,
          rating: rating || undefined,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        toast.success("Journal saved", { id: t });
        onOpenChange(false);
        qc.invalidateQueries({ queryKey: ["trades-closed"] });
        qc.invalidateQueries({ queryKey: ["trades-journal"] });
      } else {
        toast.error(data.error || "Failed to save", { id: t });
      }
    } catch {
      toast.error("Request failed", { id: t });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto scroll-finx">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-primary" /> Trade Journal
          </SheetTitle>
          <SheetDescription>
            Ticket #{ticket ?? "—"} · {symbol}. Reflect on this trade to improve future decisions.
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-3 px-1 pb-6 mt-4">
          <div className="space-y-1">
            <Label htmlFor="tj-setup">Setup / Context</Label>
            <Textarea
              id="tj-setup"
              value={setup}
              onChange={(e) => setSetup(e.target.value)}
              placeholder="What was the setup? Why did you enter? What was the market context?"
              rows={4}
            />
          </div>

          <div className="space-y-1">
            <Label>Emotion</Label>
            <Select value={emotion} onValueChange={(v) => setEmotion(v as typeof emotion)}>
              <SelectTrigger className="h-9 dm-text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                {EMOTIONS.map((e) => (
                  <SelectItem key={e.id} value={e.id}>{e.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="tj-lessons">Lessons learned</Label>
            <Textarea
              id="tj-lessons"
              value={lessons}
              onChange={(e) => setLessons(e.target.value)}
              placeholder="What went well? What would you do differently?"
              rows={3}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="tj-tags">Tags (comma separated)</Label>
            <Input
              id="tj-tags"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="breakout, news, london-session"
            />
          </div>

          <div className="space-y-1">
            <Label>Rating</Label>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRating(n === rating ? 0 : n)}
                  className="p-1"
                  aria-label={`Rate ${n} stars`}
                >
                  <Star className={cn("h-5 w-5", n <= rating ? "fill-warning text-warning" : "text-muted-foreground")} />
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-2 pt-2">
            <Button onClick={save} disabled={busy} className="flex-1">
              <Save className="h-4 w-4 mr-1" /> Save Entry
            </Button>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              <X className="h-4 w-4 mr-1" /> Close
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
