import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/inter";
import "./globals.css";
import { EntryRouteFocus } from "@/components/entry/route-focus";

export const metadata: Metadata = {
  title: "StateSync",
  description: "Local-first campaign workspace.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}<EntryRouteFocus /></body>
    </html>
  );
}
