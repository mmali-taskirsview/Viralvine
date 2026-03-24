import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'viralvine | Secure Stack',
  description: 'Bangladesh local report platform powered by Rust API',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bn">
      <body>
        <header className="site-header">
          <div className="wrap nav">
            <a href="/" className="brand">viralvine</a>
            <nav>
              <a href="/">ফিড</a>
              <a href="/submit">রিপোর্ট দিন</a>
              <a href="/admin">মডারেশন</a>
              <a href="/admin/login">লগইন</a>
            </nav>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
