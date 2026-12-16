import { useTranslations } from 'next-intl';
import { Link } from '@shared/lib/i18n/navigation';
import { cn } from '@shared/lib/utils';

export function LegalLinks({ className }: { className?: string }) {
  const t = useTranslations('Legal');
  const linkClass =
    'underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm';

  return (
    <nav
      aria-label={t('linksLabel')}
      className={cn(
        'flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground',
        className,
      )}
    >
      <Link href="/terms" className={linkClass}>
        {t('terms.title')}
      </Link>
      <Link href="/privacy" className={linkClass}>
        {t('privacy.title')}
      </Link>
    </nav>
  );
}
