import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LegalDocument } from '@features/public-pages/LegalDocument';

// Public: proxy.ts lets it through without a session.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Legal');
  return { title: t('terms.title'), description: t('terms.description') };
}

export default function TermsPage() {
  return <LegalDocument doc="terms" />;
}
