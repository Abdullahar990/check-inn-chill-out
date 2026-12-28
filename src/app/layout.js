import { Suspense } from "react";
import Link from "next/link";
import { Inter } from "next/font/google";
import "../kit/glass.css";
import "./globals.css";
import AuthProvider from "./components/AuthProvider";
import ToastProvider from "./components/Toast";
import Chrome from "./components/Chrome";
import HotelSheet from "./components/HotelSheet";
import { themeScript } from "../lib/theme";

// Fallback after the system fonts, so it is only downloaded where those are missing.
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], preload: false });

const title = "Check INN, Chill Out: hotel booking demo";
const description = "A portfolio demo of hotel booking with made-up hotels. Test payments only.";

export const metadata = {
  metadataBase: new URL("https://abdullah-check-inn.vercel.app"),
  title,
  description,
  openGraph: { title, description, images: ["/og.png"] },
};

export const viewport = { viewportFit: "cover" };

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <p className="demo-banner" data-notice>Portfolio demo with made-up hotels. <span>Test payments only.</span></p>
        <AuthProvider>
          <ToastProvider>
            <Chrome />
            {children}
            <footer className="footer">
              <div className="wrap">
                <p>Check INN is a student portfolio demo. The hotels are made up, payments use test cards, and demo accounts are deleted after 24 hours.</p>
                <p className="links"><Link href="/">Stays</Link><Link href="/UserInfo">Trips</Link><a href="https://github.com/Abdullahar990/check-inn-chill-out">Source code</a><a href="https://github.com/Abdullahar990/check-inn-chill-out/blob/main/CREDITS.md">Photo credits</a></p>
              </div>
            </footer>
            <Suspense>
              <HotelSheet />
            </Suspense>
          </ToastProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
