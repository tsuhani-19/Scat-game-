import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The game runs entirely in the browser, so it builds to plain files in
  // `out/` that any free static host can serve.
  output: "export",
};

export default nextConfig;
