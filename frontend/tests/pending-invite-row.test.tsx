import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl } from './setup/render';
import { PendingInviteRow } from '@/features/list-sharing/PendingInviteRow';
import {
  acceptInviteAction,
  declineInviteAction,
  acceptTemplateInviteAction,
  declineTemplateInviteAction,
} from '@/features/list-sharing/actions';
import type { PendingInvite } from '@/features/list-sharing';

vi.mock('@/features/list-sharing/actions', () => ({
  acceptInviteAction: vi.fn(),
  declineInviteAction: vi.fn(),
  acceptTemplateInviteAction: vi.fn(),
  declineTemplateInviteAction: vi.fn(),
}));

const invite: PendingInvite = {
  id: 'share-1',
  kind: 'list',
  title: 'Shared List',
};

const templateInvite: PendingInvite = {
  id: 'invite-1',
  kind: 'template',
  title: 'Weekly review',
};

describe('PendingInviteRow', () => {
  it('renders the list title with Accept and Decline actions', () => {
    renderWithIntl(<PendingInviteRow invite={invite} />);

    expect(screen.getByText('Shared List')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Accept' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Decline' })).toBeInTheDocument();
  });

  it('calls acceptInviteAction with the share id when Accept is clicked', async () => {
    const user = userEvent.setup();
    renderWithIntl(<PendingInviteRow invite={invite} />);

    await user.click(screen.getByRole('button', { name: 'Accept' }));

    expect(acceptInviteAction).toHaveBeenCalledWith('share-1');
  });

  it('calls declineInviteAction with the share id when Decline is clicked', async () => {
    const user = userEvent.setup();
    renderWithIntl(<PendingInviteRow invite={invite} />);

    await user.click(screen.getByRole('button', { name: 'Decline' }));

    expect(declineInviteAction).toHaveBeenCalledWith('share-1');
  });

  it('marks a template invitation and answers it as one', async () => {
    const user = userEvent.setup();
    renderWithIntl(<PendingInviteRow invite={templateInvite} />);

    expect(screen.getByText('Weekly review')).toBeInTheDocument();
    expect(screen.getByText('Template')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Accept' }));
    await user.click(screen.getByRole('button', { name: 'Decline' }));

    expect(acceptTemplateInviteAction).toHaveBeenCalledWith('invite-1');
    expect(declineTemplateInviteAction).toHaveBeenCalledWith('invite-1');
    expect(acceptInviteAction).not.toHaveBeenCalledWith('invite-1');
    expect(declineInviteAction).not.toHaveBeenCalledWith('invite-1');
  });
});
