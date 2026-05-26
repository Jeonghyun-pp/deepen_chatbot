import type { Metadata } from "next";
import { Nunito } from "next/font/google";
import { LanguageProvider } from "./i18n/context";
import { ThemeProvider } from "./theme/context";
import "./globals.css";

const nunito = Nunito({
  subsets: ["latin"],
  weight: ["400", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: "Knowledge Graph Chatbot",
  description: "PDF를 업로드하면 지식 그래프로 만들어주고, 그래프 위에서 대화하는 에이전트.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${nunito.className} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <ThemeProvider><LanguageProvider>{children}</LanguageProvider></ThemeProvider>
      </body>
    </html>
  );
}
