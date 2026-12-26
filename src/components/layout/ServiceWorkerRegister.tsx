"use client";

import { useEffect } from "react";

/**
 * Registers the PWA service worker (public/sw.js) in production only.
 * The SW provides the mobile companion experience: installable app with
 * read-only monitoring (cached GETs) while never caching trading mutations.
 */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator)) return;
    // Dev mode: skip (Next dev server + SW caching causes stale headaches).
    if (process.env.NODE_ENV !== "production") return;

    const register = () => {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch(() => {
          /* registration is best-effort; the app works without it */
        });
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);

  return null;
}
