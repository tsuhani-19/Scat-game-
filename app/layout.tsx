import type { Metadata, Viewport } from "next";
import { Baloo_2, Shrikhand } from "next/font/google";
import "./globals.css";

const sign = Shrikhand({ variable: "--font-sign", weight: "400", subsets: ["latin"] });
const text = Baloo_2({ variable: "--font-text", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Horn OK Skate: a free street skating game",
  description:
    "Skateboard into oncoming traffic on six roads: city, mountains, snow, desert, beach and a rainy night. Slip between the buses and jump the potholes. Free, in your browser.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#3fb4cf",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sign.variable} ${text.variable}`}>
      <body>{children}</body>
    </html>
  );
}
