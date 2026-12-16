import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LegalDocument } from '@features/public-pages/LegalDocument';

// Public: proxy.ts lets it through without a session, because Google's OAuth
// consent screen and its verification review link here (ADR-019).
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Legal');
  return { title: t('privacy.title'), description: t('privacy.description') };
}

export default function PrivacyPage() {
  return <LegalDocument doc="privacy" />;
}
