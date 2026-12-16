import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from './setup/render';
import { DemoProvider, NotForDemo } from '@/shared/ui/demo';

describe('NotForDemo', () => {
  it('shows the control to a real account', () => {
    renderWithIntl(
      <DemoProvider isDemo={false}>
        <NotForDemo reason="sharing">
          <button type="button">Invite</button>
        </NotForDemo>
      </DemoProvider>,
    );

    expect(screen.getByRole('button', { name: 'Invite' })).toBeVisible();
  });

  it('says why instead of showing the control to the demo', () => {
    renderWithIntl(
      <DemoProvider isDemo>
        <NotForDemo reason="calendar">
          <button type="button">Connect</button>
        </NotForDemo>
      </DemoProvider>,
    );

    expect(screen.queryByRole('button')).toBeNull();
    expect(
      screen.getByText('Google Calendar is turned off in the demo.'),
    ).toBeVisible();
  });
});
