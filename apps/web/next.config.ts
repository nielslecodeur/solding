import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  turbopack: {
    // apps/web is a standalone app (no root workspace); pin the root so Next does not guess from parent lockfiles.
    root: path.resolve(__dirname),
    // @anchor-lang/core's browser build has a dead `require("fs")` (Node-only wallet loader): stub it in the browser.
    resolveAlias: { fs: { browser: "./lib/empty.js" } },
  },
};

export default nextConfig;
