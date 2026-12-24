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

export const SurpriseIcon = icon(
  <>
    <rect x="4" y="4" width="16" height="16" rx="3.5" />
    <path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" strokeWidth="2.6" />
  </>,
);

/** Points north until it is turned. */
export const ArrowIcon = icon(<path d="M12 20V4m-6 6 6-6 6 6" />);

/** One for each layer, the same wherever that layer appears. */
export const LAYER_ICONS = {
  service_requests: icon(<path d="M4 10v4h3l8 4V6l-8 4zM18.5 9.5a4 4 0 0 1 0 5M8 14l1.5 5" />),
  fire_calls: icon(<path d="M3 12h4l2.5-6 4.5 12 2.5-6H21" />),
  transit: icon(
    <>
      <rect x="5" y="4" width="14" height="13" rx="2.5" />
      <path d="M5 11h14M8 17v3m8-3v3M8.5 14h.01m6.99 0h.01" />
    </>,
  ),
  parks: icon(<path d="m12 3 5 6h-3l4 5H6l4-5H7zM12 14v7" />),
  attractions: icon(<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.9-5.2 2.9 1-5.9-4.3-4.1 5.9-.8z" />),
  businesses: icon(<path d="M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 10.5h1.5a2.5 2.5 0 0 1 0 5H16M8.5 3v2.5m4-2.5v2.5" />),
  homes: icon(<path d="m4 11 8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6" />),
  building_permits: icon(<path d="M4 20h16M7 20V8m10 12V8M4 8h16M7 8l5-4 5 4M7 14h10" />),
};

/** One for each thing to look for. Those not here use their layer's. */
export const WANT_ICONS = {
  view: icon(<path d="m2.5 19 6.5-10 4 6 2.5-3.5L21.5 19zM17 6h.01" />),
  parks: LAYER_ICONS.parks,
  play: icon(<path d="M5 20 8 4h8l3 16M10 4v9m4-9v9M9 13h6" />),
  coffee: LAYER_ICONS.businesses,
  food: icon(<path d="M7 3v18M4.5 3v5a2.5 2.5 0 0 0 5 0V3M17 21V3c-2.5 1.5-3.5 4-3.5 8H17" />),
  bars: icon(<path d="M5 4h14l-7 8zM12 12v8m-4 0h8" />),
  groceries: icon(<path d="M5 8h14l-1 12H6zM9 8V7a3 3 0 0 1 6 0v1" />),
  market: icon(<path d="M4 10 6 4h12l2 6zM5.5 10v10h13V10M10 20v-5h4v5" />),
  museum: icon(<path d="M4 9l8-5 8 5zM6 9v8m4-8v8m4-8v8m4-8v8M4 20h16" />),
  library: icon(<path d="M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zm0 0v14" />),
  transit: LAYER_ICONS.transit,
  price: LAYER_ICONS.homes,
};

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
