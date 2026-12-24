/** @type {import("next").NextConfig} */
const nextConfig = {
  transpilePackages: ["@lumora/config", "@lumora/core"],
  // Lint is enforced by root `eslint .` and `turbo run lint` (ESLint 9 flat config).
  eslint: { ignoreDuringBuilds: true }
};

export default nextConfig;
