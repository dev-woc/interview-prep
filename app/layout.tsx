import type { Metadata, Viewport } from 'next';
import type React from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'interview-prep',
  description: 'Resume-driven, role/company-tailored interview prep.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
