import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import AuthProvider from "./components/AuthProvider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const title = "Check INN, Chill Out: hotel booking demo";
const description = "A portfolio demo of hotel booking with made-up hotels. No real bookings or payments.";

export const metadata = {
  metadataBase: new URL("https://abdullah-check-inn.vercel.app"),
  title,
  description,
  openGraph: { title, description, images: ["/og.png"] },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable}`}>
        <p className="demo-banner">Portfolio demo with made-up hotels. No real bookings or payments.</p>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
