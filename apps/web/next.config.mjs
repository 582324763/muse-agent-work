/** @type {import("next").NextConfig} */
const nextConfig = {
  transpilePackages: ["@lumora/config", "@lumora/core", "@lumora/db"],
  // @lumora/core ships TypeScript sources with NodeNext-style ".js" relative
  // specifiers (tsc maps them to ".ts"); teach webpack the same resolution.
  webpack: (config) => {
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      ".js": [".ts", ".tsx", ".js"]
    };
    return config;
  },
  // Lint is enforced by root `eslint .` and `turbo run lint` (ESLint 9 flat config).
  eslint: { ignoreDuringBuilds: true },
  // T405: static security headers; nonce CSP is set per-request in middleware.ts.
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()"
          },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          { key: "X-Permitted-Cross-Domain-Policies", value: "none" }
        ]
      }
    ];
  }
};

export default nextConfig;
