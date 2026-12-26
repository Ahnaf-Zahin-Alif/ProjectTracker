import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Now · Ahnaf',
  description: 'Public build log and active project showcase for Ahnaf.'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
