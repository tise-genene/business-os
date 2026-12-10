import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Business OS — Ethiopian Financial & Operations Platform",
  description:
    "Multi-tenant financial control, double-entry accounting, configurable industry extensions, and Ethiopian regulatory compliance OS.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
