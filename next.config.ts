import type { NextConfig } from "next";
const config: NextConfig = {
  // Preserve the listener's origin for Clerk's same-URL rewrite on loopback.
  skipProxyUrlNormalize: true,
  // A browser's cached guest landing page must miss after sign-in so the
  // proxy can serve the private dashboard without waiting for Clerk JS.
  async headers() {
    return [{ source: "/", headers: [{ key: "Vary", value: "Cookie" }] }];
  },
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
