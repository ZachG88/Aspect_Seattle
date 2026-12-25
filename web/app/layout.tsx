import "./globals.css";
import type { Metadata } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";

// Served from our own site, so no font company sees who visits.
const overpass = localFont({
  src: "./fonts/overpass.woff2",
  weight: "100 900",
  fallback: ["system-ui", "sans-serif"],
});

export const metadata: Metadata = {
  title: "Aspect Seattle",
  description:
    "See what is changing around Seattle, with a source for every number.",
  icons: "/logo.svg",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className={overpass.className}>{children}</body>
    </html>
  );
}
