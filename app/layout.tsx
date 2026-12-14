import type { Metadata } from "next";
import "./globals.css";


export const metadata: Metadata = {
  title: "Customer Support AI Agent",
  description: "Powered by Claude — intelligent, empathetic customer support",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="font-sans">{children}</body>
    </html>
  );
}
