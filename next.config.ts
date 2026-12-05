import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // Cache Components forces every dynamic read to sit inside <Suspense>.
  // This app is entirely session-scoped, so that model buys nothing and
  // costs a lot of ceremony. Leave it off until a route actually needs it.
  cacheComponents: false,
  serverExternalPackages: ["mongoose", "@node-rs/argon2"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withNextIntl(nextConfig);