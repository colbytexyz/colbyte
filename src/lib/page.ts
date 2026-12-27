import type { Metadata } from "next";
import { ASSETS } from "@/config/assets";
import { BRAND } from "@/config/brand";

/** Title, description, canonical and share card of a page. */
export function pageMeta(path: string, title: string, description: string): Metadata {
  const images = [{ url: ASSETS.share, width: 1200, height: 630, alt: `${BRAND.name}. ${BRAND.tagline}` }];
  const full = path === "/" ? title : `${title} | ${BRAND.name}`;
  return {
    title: { absolute: full },
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: BRAND.name, title: full, description, url: path, images },
    twitter: { card: "summary_large_image", title: full, description, images },
  };
}
