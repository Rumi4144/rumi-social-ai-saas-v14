"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";

export default function LandingNav() {
  const [open, setOpen] = useState(false);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function close() {
    setOpen(false);
  }

  return (
    <nav className={`landing-nav${open ? " is-open" : ""}`} aria-label="Account">
      <div id={menuId} className="landing-nav-links">
        <a href="#how-it-works" onClick={close}>
          How it works
        </a>
        <a href="#trial" onClick={close}>
          Free trial
        </a>
        <Link href="/login" onClick={close}>
          Sign in
        </Link>
        <Link className="button landing-nav-mobile-cta" href="/signup" onClick={close}>
          Start free
        </Link>
      </div>
      <div className="landing-nav-actions">
        <Link className="button landing-nav-desktop-cta" href="/signup">
          Start free
        </Link>
        <button
          type="button"
          className="landing-nav-toggle"
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Close" : "Menu"}
        </button>
      </div>
    </nav>
  );
}
