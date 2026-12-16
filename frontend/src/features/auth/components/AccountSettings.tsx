import { useTranslations } from 'next-intl';
import { cn } from '@shared/lib/utils';
import { LegalLinks } from '@features/public-pages/LegalLinks';
import { LoginSignOutButton } from './LoginSignOutButton';
import { DeleteAccount } from './DeleteAccount';
import { NotForDemo } from '@/shared/ui/demo';

interface AccountSettingsProps {
  locale: string;
  email: string;
  name: string | null;
  className?: string;
}

export function AccountSettings({
  locale,
  email,
  name,
  className,
}: AccountSettingsProps) {
  const t = useTranslations('Settings');
  return (
    <div className={cn('flex flex-col gap-4', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 text-sm">
          {name ? <div className="font-medium">{name}</div> : null}
          <div className="truncate text-muted-foreground">
            {t('signedInAs', { email })}
          </div>
          <LegalLinks className="mt-1 text-xs" />
        </div>
        <LoginSignOutButton locale={locale} />
      </div>
      <NotForDemo reason="deletion">
        <DeleteAccount locale={locale} />
      </NotForDemo>
    </div>
  );
}
