import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { KeepFormValues } from '@/components/keep-form-values';
import { storeOnThisHost } from '@/lib/domains/origin';

const inter = Inter({ subsets: ['latin'], display: 'swap', variable: '--font-inter' });

const ours: Metadata = {
  title: {
    default: 'MethodePay',
    template: '%s · MethodePay',
  },
  description:
    'Hosted checkout for merchants the big processors turn away. Nine payment rails, six checkout designs, no WordPress required.',
  robots: { index: false, follow: false },
};

/** Our name stays off a store's own domain. */
export async function generateMetadata(): Promise<Metadata> {
  return (await storeOnThisHost()) ? { title: { default: 'Checkout', template: '%s' }, robots: ours.robots } : ours;
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0a0e1a',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body>
        <KeepFormValues />
        {children}
      </body>
    </html>
  );
}
