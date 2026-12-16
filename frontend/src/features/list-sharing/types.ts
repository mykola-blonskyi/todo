// One row in the invitee's inbox, whichever kind of invitation it is - the
// layouts render and count them together.
export interface PendingInvite {
  id: string;
  kind: 'list' | 'template';
  title: string;
}

export interface Collaborator {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
}

// The Owner's view of an invitation not (yet) accepted: the address and
// nothing else, so it never tells whether that address has an account.
// Accepted ones are Collaborators.
export interface Invitation {
  userId: string;
  email: string;
  status: 'pending' | 'declined';
}

export type InviteOutcome = 'sent' | 'invalid' | 'declined' | 'limit' | 'error';
