import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  /* config options here */
  typescript: {
    // Type errors MUST fail the build — this is the production type gate.
    ignoreBuildErrors: false,
  },
  reactStrictMode: false,
};

export default nextConfig;
