import type { Metadata } from "next";
import { Anek_Latin, Anek_Devanagari } from "next/font/google";
import "./globals.css";

const anekLatin = Anek_Latin({
  subsets: ["latin"],
  variable: "--font-anek-latin",
  weight: ["400", "500", "600", "700"],
});

const anekDevanagari = Anek_Devanagari({
  subsets: ["devanagari"],
  variable: "--font-anek-devanagari",
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Purana Number — Move your digital life safely",
  description:
    "Find every account tied to your old Indian mobile number, plan the safe move order, prepare requests, and verify each change.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${anekLatin.variable} ${anekDevanagari.variable}`}>
      <body
        className="min-h-screen antialiased"
        style={{
          fontFamily:
            "var(--font-anek-latin), var(--font-anek-devanagari), system-ui, sans-serif",
        }}
      >
        {children}
      </body>
    </html>
  );
}
