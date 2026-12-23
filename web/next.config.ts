import type { NextConfig } from "next";

const config: NextConfig = {
  // The browser asks this site for /v1/..., and Next.js passes it to the API.
  async rewrites() {
    const api = process.env.API_URL ?? "http://localhost:8000";
    return [{ source: "/v1/:path*", destination: `${api}/v1/:path*` }];
  },
};

export default config;
