import path from "node:path";
import type { NextConfig } from "next";

// Data comes from Convex in the browser, so pages are client components and Next.js does no
// server work beyond the Clerk proxy. The app imports Convex's generated API and the shared
// trading code straight from the workspace.
const nextConfig: NextConfig = {
  experimental: {
    agentUpgrade: "security",
  },
  transpilePackages: ["@protrade/shared", "@protrade/backend"],
  images: { unoptimized: true },
  turbopack: {
    root: path.join(__dirname, "../.."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
