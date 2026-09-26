import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lime Wheels",
  description: "Same-direction rides, measured simply.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
