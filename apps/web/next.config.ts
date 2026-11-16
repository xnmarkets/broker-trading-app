import path from "node:path";
import type { NextConfig } from "next";

// Marketing site only: static informational pages, no Convex, no auth, no trading.
const nextConfig: NextConfig = {
  images: { unoptimized: true },
  turbopack: { root: path.join(__dirname, "../..") },
};

export default nextConfig;
