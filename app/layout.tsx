import type {Metadata} from 'next';
import './globals.css'; // Global styles

export const metadata: Metadata = {
  title: 'Pharmacy Management System',
  description: 'Professional internal administration dashboard for single-pharmacy management, inventory, stock movements, suppliers, and employees.',
  openGraph: {
    title: 'Pharmacy Management System',
    description: 'Professional internal administration dashboard for single-pharmacy management, inventory, stock movements, suppliers, and employees.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Pharmacy Management System',
    description: 'Professional internal administration dashboard for single-pharmacy management, inventory, stock movements, suppliers, and employees.',
  },
};

export default function RootLayout({children}: {children: React.ReactNode}) {
  return (
    <html lang="en">
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
