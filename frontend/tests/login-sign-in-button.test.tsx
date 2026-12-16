import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from './setup/render';
import { LoginSignInButton } from '@/features/auth/components/LoginSignInButton';

vi.mock('next-auth/react', () => ({
  getCsrfToken: () => Promise.resolve('csrf'),
}));

function callbackUrls(container: HTMLElement) {
  return Array.from(
    container.querySelectorAll<HTMLInputElement>('input[name="callbackUrl"]'),
  ).map((input) => input.value);
}

describe('LoginSignInButton', () => {
  // Without one, Auth.js reuses the last sign-out's redirect, the sign-in page.
  it('returns to the home page when no callbackUrl is given, for sign-in and the demo', async () => {
    const { container } = renderWithIntl(<LoginSignInButton demo />);
    await screen.findByRole('button', { name: 'Try the demo' });

    expect(callbackUrls(container)).toEqual(['/en', '/en']);
  });

  it('keeps the deep link it was given', async () => {
    const { container } = renderWithIntl(
      <LoginSignInButton callbackUrl="http://localhost:3000/en/lists/42" />,
    );
    await screen.findByRole('button', {
      name: 'Continue to login.blonskyi.dev',
    });

    expect(callbackUrls(container)).toEqual([
      'http://localhost:3000/en/lists/42',
    ]);
  });
});
