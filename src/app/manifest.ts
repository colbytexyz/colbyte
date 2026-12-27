import type { MetadataRoute } from "next";
import { ASSETS } from "@/config/assets";
import { BRAND } from "@/config/brand";
export default function manifest(): MetadataRoute.Manifest {
  return { name: BRAND.name, short_name: BRAND.name, description: BRAND.description, start_url: "/", display: "browser", background_color: "#fcfcfc", theme_color: "#4f7a24", icons: [{ src: ASSETS.icon, sizes: "512x512", type: "image/png" }] };
}
