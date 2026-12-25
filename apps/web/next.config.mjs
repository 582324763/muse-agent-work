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
  eslint: { ignoreDuringBuilds: true }
};

export default nextConfig;
