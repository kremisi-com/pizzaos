import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return { id: "/", name: "PizzaOS Client", short_name: "PizzaOS", description: "Ordina con PizzaOS", lang: "it",
    start_url: "/ordina/ordini", scope: "/", display: "standalone", icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }] };
}
