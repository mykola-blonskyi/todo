import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { renderWithIntl } from './setup/render';
import { LegalDocument } from '@/features/public-pages/LegalDocument';
import { PublicHome } from '@/features/public-pages/PublicHome';
import { locales } from '@shared/lib/i18n/config';
import en from '../messages/en.json';
import ru from '../messages/ru.json';
import uk from '../messages/uk.json';
import es from '../messages/es.json';

vi.mock('next-auth/react', () => ({
  getCsrfToken: () => Promise.resolve('csrf'),
}));

const catalogs = { en, ru, uk, es };

function renderIn(locale: keyof typeof catalogs, ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale={locale} messages={catalogs[locale]}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe('PublicHome', () => {
  it('names the app, says what it does, and offers sign-in with the legal links', async () => {
    renderWithIntl(<PublicHome />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'todolist' }),
    ).toBeInTheDocument();
    for (const title of [
      'Lists and tasks',
      'Sharing by email',
      'Recurring templates',
      'Google Calendar, if you want it',
    ]) {
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    }
    expect(
      await screen.findByRole('button', {
        name: 'Continue to login.blonskyi.dev',
      }),
    ).toBeEnabled();
    const legal = screen.getByRole('navigation', { name: 'Legal' });
    expect(
      within(legal).getByRole('link', { name: 'Terms of Use' }),
    ).toHaveAttribute('href', '/terms');
    expect(
      within(legal).getByRole('link', { name: 'Privacy Policy' }),
    ).toHaveAttribute('href', '/privacy');
  });
});

describe('LegalDocument', () => {
  it('links the Limited Use statement to Google’s policy and the contact address to mail', () => {
    renderWithIntl(<LegalDocument doc="privacy" />);

    expect(
      screen.getByRole('link', {
        name: 'https://developers.google.com/terms/api-services-user-data-policy',
      }),
    ).toHaveAttribute(
      'href',
      'https://developers.google.com/terms/api-services-user-data-policy',
    );
    // The sentence's own full stop stays outside the link.
    expect(
      screen.getByRole('link', {
        name: 'https://myaccount.google.com/permissions',
      }),
    ).toHaveAttribute('href', 'https://myaccount.google.com/permissions');
    expect(
      screen.getAllByRole('link', { name: 'nikolay.blonskiy@gmail.com' })[0],
    ).toHaveAttribute('href', 'mailto:nikolay.blonskiy@gmail.com');
    expect(screen.queryByText(/\{email\}/)).not.toBeInTheDocument();
  });

  it('shows no translation notice in English', () => {
    renderWithIntl(<LegalDocument doc="terms" />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Terms of Use' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: en.Legal.readEnglish }),
    ).not.toBeInTheDocument();
  });

  it.each(locales.filter((locale) => locale !== 'en'))(
    'points %s readers to the authoritative English text',
    (locale) => {
      renderIn(locale, <LegalDocument doc="privacy" />);

      expect(
        screen.getByRole('link', { name: catalogs[locale].Legal.readEnglish }),
      ).toHaveAttribute('href', '/privacy');
    },
  );
});

// Every translation must say exactly what the English says: same sections,
// same paragraphs, same links.
describe.each(locales.filter((locale) => locale !== 'en'))(
  'legal catalog: %s',
  (locale) => {
    const links = (text: string) =>
      text.match(/https:\/\/[^\s)]*[^\s).,;:]|\{email\}/g)?.join(' ') ?? '';

    it.each(['terms', 'privacy'] as const)('%s matches English', (doc) => {
      const source = en.Legal[doc].sections;
      const translated = catalogs[locale].Legal[doc].sections;

      expect(translated.map((s) => s.paragraphs.length)).toEqual(
        source.map((s) => s.paragraphs.length),
      );
      expect(translated.flatMap((s) => s.paragraphs.map(links))).toEqual(
        source.flatMap((s) => s.paragraphs.map(links)),
      );
    });
  },
);
