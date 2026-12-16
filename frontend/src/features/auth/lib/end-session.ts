import { cookies } from 'next/headers';
import { clearAppearanceCookies } from '@features/preferences/server';
import { LOCALE_COOKIE } from '@shared/lib/i18n/config';
import { signOut } from './auth';

// Not in actions.ts: every export of a 'use server' file is callable from the
// browser, and this one takes its redirect target as an argument. Shared by
// sign-out, account deletion and the /api/account-deleted route.
export async function endSession(redirectTo: string): Promise<void> {
  // signOut redirects by throwing; nothing after it runs.
  await clearAppearanceCookies();
  // Owned by next-intl, not the preferences feature, so it's cleared here
  // rather than folded into clearAppearanceCookies.
  (await cookies()).delete({ name: LOCALE_COOKIE, path: '/' });
  await signOut({ redirectTo });
}
