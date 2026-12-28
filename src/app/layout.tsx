import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Baloo_2, M_PLUS_Rounded_1c } from "next/font/google";
import { WorldBackdrop } from "@/components/world/WorldBackdrop";
import { TransitionProvider } from "@/components/transition/TransitionProvider";
import { SettingsProvider } from "@/lib/settings";
import { publicSettings } from "@/server/config";
import { MOTION_BOOT_SCRIPT } from "@/lib/motion";
import "@/styles/tokens.css";
import "@/styles/base.css";
import "@/styles/ui.css";
import "@/styles/world.css";
import "@/styles/transition.css";
import "@/styles/pages.css";
import "@/styles/forms.css";

const baloo = Baloo_2({ subsets: ["latin"], variable: "--font-baloo", display: "swap" });
const rounded = M_PLUS_Rounded_1c({
  subsets: ["latin"],
  weight: ["400", "500", "700", "800"],
  variable: "--font-rounded",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Tropang Pochi", template: "%s | Tropang Pochi" },
  description: "Shared bills for the group: request a split, record what you paid, see what's overdue.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#123b40",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading request headers keeps every page dynamically rendered so the CSP nonce applies.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    // data-motion is set before paint by the boot script, so React must not "correct" it.
    <html lang="en" className={`${baloo.variable} ${rounded.variable}`} suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: MOTION_BOOT_SCRIPT }} />
      </head>
      <body>
        <WorldBackdrop />
        <SettingsProvider value={publicSettings()}>
          <TransitionProvider>{children}</TransitionProvider>
        </SettingsProvider>
      </body>
    </html>
  );
}
