import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

export default function nextConfig(phase: string): NextConfig {
  const images = { unoptimized: true };
  if (phase !== PHASE_DEVELOPMENT_SERVER) return { output: "export", images };

  const apiPort = process.env.WILDBENCH_API_PORT ?? "31114";
  if (!/^\d+$/.test(apiPort) || Number(apiPort) < 1 || Number(apiPort) > 65535) {
    throw new RangeError("WILDBENCH_API_PORT must be a valid TCP port.");
  }
  return {
    images,
    async rewrites() {
      return [{ source: "/api/:path*", destination: `http://127.0.0.1:${apiPort}/api/:path*` }];
    },
  };
}
