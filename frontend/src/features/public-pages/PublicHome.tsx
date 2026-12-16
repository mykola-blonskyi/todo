import { useTranslations } from 'next-intl';
import { CalendarDays, ListChecks, Repeat, Users } from 'lucide-react';
import { LoginSignInButton } from '@features/auth/components/LoginSignInButton';
import { demoEnabled } from '@shared/lib/demo';
import { LegalLinks } from './LegalLinks';

const FEATURES = [
  { key: 'lists', Icon: ListChecks },
  { key: 'sharing', Icon: Users },
  { key: 'templates', Icon: Repeat },
  { key: 'calendar', Icon: CalendarDays },
] as const;

// What a signed-out visitor sees at /{locale}. One static design for every
// layout, like the legal pages. It is also the homepage Google's OAuth review
// looks at: it has to describe the app and link to the Privacy Policy.
export function PublicHome({
  accountDeleted = false,
}: {
  accountDeleted?: boolean;
}) {
  const t = useTranslations('Home');

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-12 sm:px-6 sm:py-20">
      {accountDeleted ? (
        <p
          role="status"
          className="mb-8 rounded-lg border bg-muted px-4 py-3 text-center text-sm"
        >
          {t('accountDeleted')}
        </p>
      ) : null}
      <section className="text-center">
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">
          todolist
        </h1>
        <p className="mt-3 text-lg font-medium sm:text-xl">{t('tagline')}</p>
        <p className="mx-auto mt-4 max-w-prose text-base leading-relaxed text-muted-foreground">
          {t('intro')}
        </p>
      </section>

      <section
        aria-labelledby="sign-in-heading"
        className="mx-auto mt-10 w-full max-w-sm"
      >
        <h2 id="sign-in-heading" className="sr-only">
          {t('signInHeading')}
        </h2>
        <LoginSignInButton demo={demoEnabled()} />
      </section>

      <section aria-labelledby="features-heading" className="mt-16">
        <h2
          id="features-heading"
          className="text-center text-2xl font-bold tracking-tight"
        >
          {t('featuresHeading')}
        </h2>
        <ul className="mt-8 grid gap-4 sm:grid-cols-2">
          {FEATURES.map(({ key, Icon }) => (
            <li key={key} className="rounded-xl border bg-card p-5">
              <Icon aria-hidden="true" className="h-6 w-6 text-primary" />
              <h3 className="mt-3 font-semibold">{t(`${key}.title`)}</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                {t(`${key}.body`)}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <footer className="mt-16 flex flex-col items-center gap-2 border-t pt-6 text-center">
        <p className="text-sm text-muted-foreground">{t('footer')}</p>
        <LegalLinks className="justify-center" />
      </footer>
    </main>
  );
}
