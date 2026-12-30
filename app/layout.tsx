import type { Metadata, Viewport } from "next";
import { Gajraj_One, Khand, Shrikhand } from "next/font/google";
import "./globals.css";

/** Drawn after the lettering painted on Indian walls and trucks. */
const sign = Gajraj_One({ variable: "--font-sign", weight: "400", subsets: ["latin"] });
const text = Khand({ variable: "--font-text", weight: ["500", "600", "700"], subsets: ["latin"] });
/** Only for the shop signs in the street. */
const shop = Shrikhand({ variable: "--font-shop", weight: "400", subsets: ["latin"], preload: false });

export const metadata: Metadata = {
  title: "Horn OK Skate: a free street skating game",
  description:
    "Skateboard into oncoming traffic on six roads: city, mountains, snow, desert, beach and a rainy night. Slip between the buses and jump the potholes. Free, in your browser.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#15122b",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sign.variable} ${text.variable} ${shop.variable}`}>
      <body>{children}</body>
    </html>
  );
}
