import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: ".next-retlex",
  experimental: { cpus: 1, webpackBuildWorker: false },
  webpack(config) { config.parallelism = 1; return config; },

  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**",
      },
    ],
  },
};

export default nextConfig;
