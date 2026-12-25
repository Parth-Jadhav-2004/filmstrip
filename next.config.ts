import type { NextConfig } from "next";
const config: NextConfig = {
  // Preserve the listener's origin for Clerk's same-URL rewrite on loopback.
  skipProxyUrlNormalize: true,
  serverExternalPackages: [
    "@libsql/client",
    "libsql",
    "pg",
    "@aws-amplifygen3/db-js",
  ],
  devIndicators: false,
  turbopack: { root: process.cwd() },
};
export default config;
