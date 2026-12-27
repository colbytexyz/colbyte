import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Footer } from "@/components/site/Footer";
import { Header } from "@/components/site/Header";
import { WalletModalProvider } from "@/components/wallet/WalletButton";
import { WalletProvider } from "@/components/wallet/WalletProvider";
import { ASSETS } from "@/config/assets";
import { BRAND, DOMAIN_LIVE } from "@/config/brand";
import { BAR } from "@/config/contracts";
import "./globals.css";

const sans = localFont({ src: "../fonts/geist.woff2", variable: "--f-geist", weight: "100 900", display: "swap" });
const ui = localFont({ src: "../fonts/instrument-sans.woff2", variable: "--f-ui", weight: "400 700", display: "swap" });
const mono = localFont({ src: "../fonts/geist-mono.woff2", variable: "--f-mono", weight: "100 900", display: "swap", preload: false });
const pixel = localFont({ src: "../fonts/geist-pixel.woff2", variable: "--f-pixel", weight: "400", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(BRAND.url),
  title: `${BRAND.name}. ${BRAND.tagline}`,
  description: BRAND.description,
  applicationName: BRAND.name,
  robots: DOMAIN_LIVE ? undefined : { index: false, follow: false },
  icons: { icon: [{ url: ASSETS.favicon, sizes: "48x48" }, { url: ASSETS.icon, type: "image/png", sizes: "512x512" }], apple: ASSETS.apple },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#fcfcfc" }, { media: "(prefers-color-scheme: dark)", color: "#0f1312" }] };

// Set before the first paint: a reader who chose dark never sees a flash of light, and a closed line at the top stays closed.
const THEME = `try{var t=localStorage.getItem("cb1.theme");if(t==="dark")document.documentElement.dataset.theme="dark";if(localStorage.getItem("cb1.bar")==="${BAR}")document.documentElement.dataset.bar="off"}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${ui.variable} ${mono.variable} ${pixel.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME }} /></head>
      <body>
        <WalletProvider>
          <WalletModalProvider>
            <Header />
            <main id="content">{children}</main>
            <Footer />
          </WalletModalProvider>
        </WalletProvider>
      </body>
    </html>
  );
}
