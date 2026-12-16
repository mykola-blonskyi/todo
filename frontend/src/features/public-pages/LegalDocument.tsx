import { Fragment } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { Link } from '@shared/lib/i18n/navigation';
import { LegalLinks } from './LegalLinks';

// Not part of the src/layouts/* system (ADR-017): one static design for every
// layout, rendered inside the active Shell like any other page.
const CONTACT_EMAIL = 'nikolay.blonskiy@gmail.com';
const LAST_UPDATED = new Date('2026-12-16');

type LegalDoc = 'terms' | 'privacy';

interface Section {
  title: string;
  paragraphs: string[];
}

// Catalog paragraphs are plain strings so all four translations stay easy to
// diff; addresses inside them become links here. A URL never ends in the
// punctuation that closes its sentence.
const LINKABLE = /(https:\/\/[^\s)]*[^\s).,;:]|\{email\})/;

function Paragraph({ text }: { text: string }) {
  return (
    <p>
      {text.split(LINKABLE).map((part, i) => {
        if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
        const isEmail = part === '{email}';
        return (
          <a
            key={i}
            href={isEmail ? `mailto:${CONTACT_EMAIL}` : part}
            className="break-words font-medium text-foreground underline underline-offset-4"
          >
            {isEmail ? CONTACT_EMAIL : part}
          </a>
        );
      })}
    </p>
  );
}

export function LegalDocument({ doc }: { doc: LegalDoc }) {
  const t = useTranslations('Legal');
  const format = useFormatter();
  const locale = useLocale();
  const sections = t.raw(`${doc}.sections`) as Section[];

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10 sm:px-6 sm:py-14">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">
          {t(`${doc}.title`)}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t('lastUpdated', {
            date: format.dateTime(LAST_UPDATED, {
              dateStyle: 'long',
              timeZone: 'UTC',
            }),
          })}
        </p>
      </header>

      {locale !== 'en' ? (
        <p className="mt-6 rounded-lg border bg-muted/50 p-4 text-sm">
          {t('translationNotice')}{' '}
          <Link
            href={`/${doc}`}
            locale="en"
            className="font-medium underline underline-offset-4"
          >
            {t('readEnglish')}
          </Link>
        </p>
      ) : null}

      {sections.map((section) => (
        <section key={section.title} className="mt-8">
          <h2 className="text-lg font-semibold">{section.title}</h2>
          <div className="mt-2 space-y-3 text-base leading-relaxed text-muted-foreground">
            {section.paragraphs.map((paragraph) => (
              <Paragraph key={paragraph} text={paragraph} />
            ))}
          </div>
        </section>
      ))}

      <footer className="mt-12 flex flex-wrap items-center gap-x-6 gap-y-2 border-t pt-6">
        <LegalLinks />
        <Link href="/" className="text-sm underline underline-offset-4">
          {t('backToApp')}
        </Link>
      </footer>
    </main>
  );
}
