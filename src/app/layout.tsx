import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "hookrelay",
  description: "Self-hosted webhook ingest, verification, and delivery relay",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-zinc-50 font-sans text-sm text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
        {children}
      </body>
    </html>
  );
}
