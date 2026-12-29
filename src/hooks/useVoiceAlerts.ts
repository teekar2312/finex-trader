"use client";

import { useEffect, useRef } from "react";
import type { WsEvent } from "@/hooks/useWebSocket";

/**
 * Voice alerts (Tier-3 feature) via the Web Speech API — no server, no API
 * key, works offline. Speaks Indonesian phrases for key trading events:
 * position open/close, kill switch, bridge down.
 *
 * The hook receives the SSE `lastEvent` from useWebSocket (single shared
 * EventSource — no extra connection) and announces each event once.
 * Enabled state lives in localStorage ("finex-voice") and is toggled from
 * the Topbar speaker button.
 */

const STORAGE_KEY = "finex-voice";

export function isVoiceEnabled(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(STORAGE_KEY) === "1";
}

export function setVoiceEnabled(on: boolean): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, on ? "1" : "0");
  if (on) speak("Peringatan suara aktif");
}

export function speak(text: string): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "id-ID";
    u.rate = 1.05;
    const voices = window.speechSynthesis.getVoices();
    const id = voices.find((v) => v.lang?.toLowerCase().startsWith("id"));
    if (id) u.voice = id;
    window.speechSynthesis.cancel(); // don't queue up a backlog
    window.speechSynthesis.speak(u);
  } catch {
    // Speech API unavailable — silent no-op.
  }
}

interface PositionPayload {
  type?: string;
  ticket?: number;
  symbol?: string;
  side?: string;
  lots?: number;
  reason?: string;
  profit?: number;
}

function phraseFor(ev: WsEvent): string | null {
  if (!ev || typeof ev.data !== "object" || ev.data === null) return null;
  const d = ev.data as Partial<PositionPayload> & { active?: boolean };

  switch (ev.event) {
    case "position": {
      if (d.type === "open") {
        return `Order ${String(d.symbol ?? "")} ${String(d.side ?? "").toLowerCase()} ${d.lots ?? 0} lot dibuka`;
      }
      if (d.type === "close") {
        const p = typeof d.profit === "number" ? d.profit : null;
        const hasil = p === null ? "" : p >= 0 ? ` profit ${p.toFixed(2)}` : ` rugi ${Math.abs(p).toFixed(2)}`;
        return `Posisi ${String(d.symbol ?? "")} tertutup${d.reason ? ` oleh ${d.reason}` : ""}${hasil}`;
      }
      return null;
    }
    case "kill-switch":
      if (d.active === true) return "Perhatian. Kill switch aktif. Trading dibekukan.";
      return "Kill switch dimatikan";
    case "bridge-down":
      return "Koneksi bridge terputus";
    case "bridge-up":
      return "Koneksi bridge pulih";
    default:
      return null;
  }
}

export function useVoiceAlerts(lastEvent: WsEvent | null): void {
  const lastSpokenRef = useRef<WsEvent | null>(null);

  useEffect(() => {
    if (!lastEvent) return;
    // Only react to NEW events (same object identity = already processed).
    if (lastEvent === lastSpokenRef.current) return;
    lastSpokenRef.current = lastEvent;

    if (!isVoiceEnabled()) return;
    const phrase = phraseFor(lastEvent);
    if (phrase) speak(phrase);
  }, [lastEvent]);
}
