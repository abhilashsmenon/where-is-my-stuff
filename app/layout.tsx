import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Where Is My Stuff?",
  description: "A shared home for everything you own.",
  applicationName: "Where Is My Stuff?",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "My Stuff", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/icon-192.png" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#f8f8f2" };

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
