import type { MetadataRoute } from "next";
import { BRAND } from "@/config/brand";
import { DOCS, PAGES } from "@/config/nav";
export default function sitemap(): MetadataRoute.Sitemap {
  return [...new Set(["/", ...Object.keys(PAGES), ...DOCS.map((d) => d.href)])].map((p) => ({ url: `${BRAND.url}${p === "/" ? "" : p}` }));
}
