"use client";

export default function PortalPrintButton() {
  return (
    <p className="portal-print">
      <button type="button" className="portal-print-button" onClick={() => window.print()}>
        Print this review
      </button>
    </p>
  );
}
