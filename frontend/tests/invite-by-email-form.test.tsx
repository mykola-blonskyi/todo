import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl } from './setup/render';
import { InviteByEmailForm } from '@/features/list-sharing/InviteByEmailForm';
import type { InviteOutcome } from '@/features/list-sharing';

async function submit(outcome: InviteOutcome, email: string) {
  const user = userEvent.setup();
  const invite = vi.fn().mockResolvedValue(outcome);
  renderWithIntl(<InviteByEmailForm invite={invite} />);

  await user.type(screen.getByLabelText('Email address'), email);
  await user.click(screen.getByRole('button', { name: 'Invite' }));

  const status = screen.getByRole('status');
  await waitFor(() => expect(status).not.toBeEmptyDOMElement());
  return { invite, status };
}

describe('InviteByEmailForm', () => {
  // The backend answers the same for an address with or without an account,
  // so the form must not tell them apart either.
  it.each(['known@example.com', 'Nobody.Here@Example.com'])(
    'says the invitation was sent to %s and clears the field',
    async (email) => {
      const { invite, status } = await submit('sent', `  ${email} `);

      expect(invite).toHaveBeenCalledWith(email);
      expect(status).toHaveTextContent(`Invitation sent to ${email}`);
      expect(screen.getByLabelText('Email address')).toHaveValue('');
    },
  );

  it.each([
    ['invalid', 'Enter the full email address of someone other than you.'],
    ['declined', 'This person declined an earlier invitation here.'],
    [
      'limit',
      "You've reached the limit of 20 invitations per 24 hours. Try again later.",
    ],
    ['error', "Couldn't send that invitation. Try again in a moment."],
  ] as const)(
    'explains a %s refusal and keeps the address for a retry',
    async (outcome, message) => {
      const { status } = await submit(outcome, 'someone@example.com');

      expect(status).toHaveTextContent(message);
      expect(screen.getByLabelText('Email address')).toHaveValue(
        'someone@example.com',
      );
    },
  );
});
