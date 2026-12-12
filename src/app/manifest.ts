import { workbenchDescription } from "./workbench-description";
import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "WildBench-AA · 野榜工作台",
    short_name: "WildBench-AA",
    description: workbenchDescription,
    start_url: "/builder",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#111214",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
