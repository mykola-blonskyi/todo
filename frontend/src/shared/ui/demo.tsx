'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';

const DemoContext = createContext(false);

export function DemoProvider({
  isDemo,
  children,
}: {
  isDemo: boolean;
  children: ReactNode;
}) {
  return <DemoContext value={isDemo}>{children}</DemoContext>;
}

// What the shared demo account cannot do (Rule 32). The backend refuses it
// too; this only says why instead of offering it.
export function NotForDemo({
  reason,
  children,
}: {
  reason: 'sharing' | 'calendar' | 'deletion';
  children: ReactNode;
}) {
  const t = useTranslations('Demo');
  if (!useContext(DemoContext)) {
    return children;
  }
  return <p className="text-sm text-muted-foreground">{t(reason)}</p>;
}

export function DemoBanner() {
  const t = useTranslations('Demo');
  return (
    <p
      role="status"
      className="shrink-0 border-b bg-accent px-4 py-2 text-center text-sm text-accent-foreground"
    >
      {t('banner')}
    </p>
  );
}
