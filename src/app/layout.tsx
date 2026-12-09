import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Eagle Pathway Business OS",
  description:
    "Financial, operational, double-entry accounting, and Ethiopian regulatory intelligence platform for Eagle Pathway Education Services PLC.",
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
