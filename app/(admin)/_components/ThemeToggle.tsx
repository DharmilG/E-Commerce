"use client";

import { useSyncExternalStore } from "react";

/**
 * Toggles the admin-only `.dark` token block on <html>. Storefront tokens live
 * in a separate document and are unaffected. `useSyncExternalStore` reads the
 * DOM as an external store, so there is no setState-in-effect and hydration
 * starts from the server snapshot before reading the real class.
 */
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): boolean {
  return document.documentElement.classList.contains("dark");
}

function getServerSnapshot(): boolean {
  return false;
}

export default function ThemeToggle() {
  const dark = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  function toggle() {
    const next = !getSnapshot();
    document.documentElement.classList.toggle("dark", next);
    for (const listener of listeners) listener();
  }

  return (
    <button
      type="button"
      className="sf-btn"
      data-variant="ghost"
      data-size="sm"
      onClick={toggle}
      aria-label="Toggle admin theme"
      data-theme={dark ? "dark" : "light"}
    >
      {dark ? "Light mode" : "Dark mode"}
    </button>
  );
}
