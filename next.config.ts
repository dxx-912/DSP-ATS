import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Registration photos are resized on the phone, but leave room for originals.
    serverActions: { bodySizeLimit: "6mb" },
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
