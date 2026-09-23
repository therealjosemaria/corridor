import type { NextConfig } from "next";

// Browsers always use the Vercel/page origin's /api path. The cloud deployment
// forwards it server-side, so a rider's device does not need to resolve the Pi
// tunnel hostname independently.
const apiProxyTarget = (process.env.CORRIDOR_API_PROXY_TARGET
  ?? (process.env.NODE_ENV === "production"
    ? "https://corridor-api.santacruzprimero.com"
    : "http://localhost:5050")).replace(/\/$/, "");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiProxyTarget}/api/:path*` }];
  },
};

export default nextConfig;
