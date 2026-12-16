'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { getCsrfToken } from 'next-auth/react';
import { Button } from '@ui/components/button';
import { Link } from '@shared/lib/i18n/navigation';

interface LoginSignInButtonProps {
  callbackUrl?: string;
  // demoEnabled(), read by the server component that renders this.
  demo?: boolean;
}

// A plain HTML form POSTing straight to Auth.js's own /api/auth/signin/login,
// deliberately not signIn() or a Server Action: Next.js replays a Server
// Action whose result is an external navigation, a real bug the hub already
// root-caused (its ADR-015/016/017, and this repo's ADR-016).
export function LoginSignInButton({
  callbackUrl,
  demo = false,
}: LoginSignInButtonProps) {
  const t = useTranslations('LoginPage');
  const tDemo = useTranslations('Demo');
  const locale = useLocale();
  const [csrfToken, setCsrfToken] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const loadCsrfToken = useCallback(() => {
    getCsrfToken()
      .then((token) => (token ? setCsrfToken(token) : setFailed(true)))
      .catch(() => setFailed(true));
  }, []);

  useEffect(loadCsrfToken, [loadCsrfToken]);

  // Without a token the form can only be rejected, so offer a retry rather
  // than leaving a permanently disabled button and no explanation.
  if (failed) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-destructive">{t('signInError')}</p>
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={() => {
            setFailed(false);
            loadCsrfToken();
          }}
        >
          {t('retryButton')}
        </Button>
      </div>
    );
  }

  const hiddenFields = (
    <>
      <input type="hidden" name="csrfToken" value={csrfToken ?? ''} />
      {/* Always sent: without it Auth.js falls back to the last sign-out's
          redirect, so signing in after a sign-out landed on the sign-in page. */}
      <input
        type="hidden"
        name="callbackUrl"
        value={callbackUrl ?? `/${locale}`}
      />
    </>
  );

  return (
    <div>
      <form method="POST" action="/api/auth/signin/login">
        {hiddenFields}
        <Button type="submit" className="w-full" disabled={!csrfToken}>
          {t('signInButton')}
        </Button>
      </form>
      {demo ? (
        // Credentials provider: Auth.js signs the visitor in as the demo
        // identity without leaving this site (Rule 32).
        <form method="POST" action="/api/auth/callback/demo" className="mt-3">
          {hiddenFields}
          <Button
            type="submit"
            variant="outline"
            className="w-full"
            disabled={!csrfToken}
          >
            {tDemo('tryButton')}
          </Button>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            {tDemo('tryHint')}
          </p>
        </form>
      ) : null}
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        {t.rich('consent', {
          terms: (chunks) => (
            <Link href="/terms" className="underline underline-offset-4">
              {chunks}
            </Link>
          ),
          privacy: (chunks) => (
            <Link href="/privacy" className="underline underline-offset-4">
              {chunks}
            </Link>
          ),
        })}
      </p>
    </div>
  );
}
