import type { ReactNode } from "react";

/** Drawn here, so the page needs no icon package. Text always says the same. */
const icon = (drawing: ReactNode) =>
  function Icon() {
    return (
      <svg
        className="icon"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {drawing}
      </svg>
    );
  };

export const SearchIcon = icon(
  <>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-4-4" />
  </>,
);

export const MapIcon = icon(
  <path d="m3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14m6-12v14" />,
);

export const CompareIcon = icon(<path d="M4 20V10m5 10V4m6 16v-7m5 7V7" />);

export const PinIcon = icon(
  <>
    <path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z" />
    <circle cx="12" cy="9.5" r="2.5" />
  </>,
);

/** Mount Rainier over the Sound. */
export function Mark() {
  return (
    <svg className="mark" width="34" height="34" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="var(--accent)" />
      <path d="m5 20 8-11 3 3 2-2 9 10z" fill="var(--paper)" />
      <path
        d="M5 24.500q2.75-2 5.5 0t5.5 0 5.5 0 5.5 0"
        fill="none"
        stroke="#92bdcd"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
