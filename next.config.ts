import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The game runs entirely in the browser, so it builds to plain files in
  // `out/` that any free static host can serve.
  output: "export",
  // Set when the site lives below the top of its domain, as it does on GitHub Pages.
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || undefined,
};

export default nextConfig;
