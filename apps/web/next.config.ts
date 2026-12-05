import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // apps/web is a standalone app (no root workspace); pin the root so Next does not guess from parent lockfiles.
  turbopack: { root: path.resolve(__dirname) },
};

export default nextConfig;
