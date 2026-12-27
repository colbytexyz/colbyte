/*
 * Every image of the site in one place. The artwork is the owner's. After a change, run `node scripts/brand-assets.mjs <kit> <avatar>` for the icons
 * and raise V, here and in the night images of globals.css, so that nobody keeps an old file.
 */
const V = "?v=2";
const BRAND_V = "?v=3";
const art = (name: string) => `/art/${name}.webp${V}`;

export const ASSETS = {
  mark: `/brand/mark.webp${BRAND_V}`,
  token: `/brand/token.webp${BRAND_V}`,
  share: `/brand/share.webp${BRAND_V}`,
  favicon: `/favicon.ico${BRAND_V}`,
  icon: `/icon-512.png${BRAND_V}`,
  apple: `/apple-icon.png${BRAND_V}`,
} as const;

export const ART = {
  hero: art("hero"),
  heroPhone: art("mobile/daylight"),
  heroBody: art("colby"),
  footer: art("footer"),
  console: art("console-art"),
  chat: art("chat-art"),
  facts: [art("dark-a"), art("dark-b"), art("dark-c"), art("dark-d")],
  shades: art("shades"),
  own: art("card-own"),
  pool: art("card-pool"),
  layers: art("net-art"),
  machines: art("page-machines"),
  run: art("page-run"),
  pools: art("page-pool"),
  tools: art("page-tools"),
  wide: art("wide"),
  panels: [art("panel-a"), art("panel-b"), art("panel-c")],
  walkers: [art("walk-a"), art("walk-b"), art("walk-c"), art("walk-d")],
} as const;
