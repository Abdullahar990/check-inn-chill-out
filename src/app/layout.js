import { Suspense } from "react";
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
const description = "A portfolio demo of hotel booking with made-up hotels. No real bookings or payments.";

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
        <p className="demo-banner" data-notice>Portfolio demo with made-up hotels. <span>No real bookings or payments.</span></p>
        <AuthProvider>
          <ToastProvider>
            <Chrome />
            {children}
            <Suspense>
              <HotelSheet />
            </Suspense>
          </ToastProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
