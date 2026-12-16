import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import { DemoStrip } from "@/components/DemoStrip";
import { LiveRefresh } from "@/components/Live";
import { MarketTape } from "@/components/News";
import { Sky } from "@/components/Sky";
import { env } from "@/lib/config/env";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-inter", display: "swap" });
const grotesk = Space_Grotesk({ subsets: ["latin"], weight: "700", variable: "--font-grotesk", display: "swap" });
export const revalidate = 30;
export const viewport: Viewport = { themeColor: "#000000", colorScheme: "dark" };
export function generateMetadata(): Metadata {
  const description = "An autonomous pilot trading a $100,000 paper portfolio in US stocks. Every position starts from a dated news event and clears a risk gate first.";
  return { metadataBase: new URL(env().APP_BASE_URL), title: { default: "Anchorline: reads the news, trades by the rules", template: "%s · Anchorline" }, description, openGraph: { title: "Anchorline: reads the news, trades by the rules", description, type: "website", siteName: "Anchorline", url: "/" }, twitter: { card: "summary_large_image" } };
}
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${inter.variable} ${grotesk.variable}`}><body><Sky /><DemoStrip />{children}<MarketTape /><LiveRefresh /></body></html>;
}
