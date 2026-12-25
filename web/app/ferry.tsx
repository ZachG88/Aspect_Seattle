import type { ReactNode } from "react";

/** A small ferry, for the edge of the water. Decoration only. */
function Ferry() {
  return (
    <svg className="little-ferry" viewBox="694 434 182 64" aria-hidden="true">
      <path d="M700 478h170l-10 18H712z" fill="#1d5a45" />
      <path
        d="M716 462h138v16H716zM740 450h90v12h-90z"
        fill="#fdfaf5"
        stroke="#23566a"
        strokeWidth="2"
      />
      <path d="M776 438h10v12h-10zM796 442h7v8h-7z" fill="#1d5a45" />
      <path d="M724 470h122" stroke="#23566a" strokeWidth="6" strokeDasharray="6 5" />
    </svg>
  );
}

/** The water under the header. The ferry sails when `at` changes, then stops. */
export function Waterline({ at }: { at: number }) {
  return (
    <div className="waterline" aria-hidden="true">
      <div className="route" style={{ translate: `${at}%` }}>
        <Ferry />
      </div>
    </div>
  );
}

/** Shown while something loads: a ferry that crosses until it is done. */
export function Loading({ children }: { children?: ReactNode }) {
  return (
    <div className="loading">
      <div className="crossing" aria-hidden="true">
        <div className="route">
          <Ferry />
        </div>
      </div>
      {children}
    </div>
  );
}
