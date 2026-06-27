import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "EchoScribe AI",
  description:
    "ポッドキャスト収録（mp3 など）をアップロードして、配信・ブログ用の Markdown を高精度に書き起こす Next.js アプリ。文字起こしは Google Gemini が音声を直接解析します。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body className="font-sans antialiased bg-slate-50 text-slate-900">{children}</body>
    </html>
  );
}
