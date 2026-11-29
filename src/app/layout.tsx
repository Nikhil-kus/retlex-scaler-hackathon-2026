import type { Metadata, Viewport } from "next";
import "./globals.css";
import { HindiProvider } from "@/lib/hindi-context";
import MerchantAuth from '@/components/MerchantAuth';
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import { isDemoMode } from "@/lib/demo/mode";
import DemoStatus, { DemoModeProvider } from "@/components/DemoStatus";

/**
 * Root layout — wraps ALL routes.
 *
 * Architecture note:
 *   The Sidebar is NOT rendered here anymore. Each route group provides
 *   its own navigation:
 *     - /[shopId]/* → ShopSidebar (multi-tenant, shop-aware nav)
 *     - /qr/*       → no sidebar (public customer page)
 *     - /customer   → no sidebar (customer-facing page)
 *     - /worker     → no sidebar (legacy worker page, kept for backward compat)
 *
 *   Legacy routes (/billing, /products, etc.) still render the old Sidebar
 *   via their own layout for backward compatibility.
 */


export const metadata: Metadata = {
  title: "Retlex AI",
  description: "Smart billing for Kirana, Tent House and Electronics shops",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#10b981",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const demo = isDemoMode();
  return (
    <html lang="en" suppressHydrationWarning>
      <body data-retlex-mode={demo ? "demo" : undefined} className="bg-neutral-50 text-neutral-900 flex h-screen overflow-hidden">
        <HindiProvider>
          {demo ? <DemoModeProvider>{children}<DemoStatus /></DemoModeProvider> : <><ServiceWorkerRegister /><MerchantAuth>{children}</MerchantAuth></>}
        </HindiProvider>
      </body>
    </html>
  );
}
