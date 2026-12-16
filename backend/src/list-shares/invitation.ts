import { BadRequestException, ConflictException } from '@nestjs/common';
import { ListShareStatus, Prisma, User } from '@prisma/client';
import z from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeEmail } from '../identity/parse-identity';
import { Invitation } from './invitation.model';
import { LIMITS, LimitReachedException, lockRow } from '../limits';

// What each state of a ListShare or TemplateCollaborator allows (Rules 4, 14).
// `final`: a refusal stays on record, so the Owner can neither re-invite nor
// remove it. `answerable`: the invitee may still accept or decline.
// `collaborator`: the Owner sees them as a Collaborator, not an Invitation.
const ENTRY_STATES: Record<
  ListShareStatus,
  { final: boolean; answerable: boolean; collaborator: boolean }
> = {
  pending: { final: false, answerable: true, collaborator: false },
  accepted: { final: false, answerable: false, collaborator: true },
  declined: { final: true, answerable: false, collaborator: false },
};

export const INVITATION_STATUSES = Object.values(ListShareStatus).filter(
  (status) => !ENTRY_STATES[status].collaborator,
);

export function requireNotFinal(status: ListShareStatus) {
  if (ENTRY_STATES[status].final) {
    throw new ConflictException('This person declined the invitation');
  }
}

export function requireAwaitingAnswer(status: ListShareStatus) {
  if (!ENTRY_STATES[status].answerable) {
    throw new ConflictException('Invitation already accepted or declined');
  }
}

export function toInvitation(entry: {
  userId: string;
  status: ListShareStatus;
  invitedEmail: string;
}): Invitation {
  return {
    userId: entry.userId,
    email: entry.invitedEmail,
    status: entry.status,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const emailSchema = z.email().max(254);

// The ListShare or TemplateCollaborator table, scoped to one List or template.
export interface InvitationEntries {
  find(userId: string): Promise<{ status: ListShareStatus } | null>;
  create(
    tx: Prisma.TransactionClient,
    userId: string,
    invitedEmail: string,
  ): Promise<{ status: ListShareStatus }>;
}

// The one invite path for Lists and ListTemplates (Rules 4, 30). The caller has
// already checked that `sender` owns what `entries` points at.
export async function inviteByEmail(
  prisma: PrismaService,
  sender: User,
  rawEmail: string,
  entries: InvitationEntries,
): Promise<Invitation> {
  const parsed = emailSchema.safeParse(normalizeEmail(rawEmail));
  if (!parsed.success) {
    throw new BadRequestException('That is not a valid email address');
  }
  const email = parsed.data;
  // Reserved for addresses that cannot exist (RFC 2606), the demo account's
  // among them: refusing the whole TLD keeps the demo uninvitable without
  // answering differently for its address (Rules 4, 32).
  if (email.endsWith('.invalid')) {
    throw new BadRequestException('That is not a valid email address');
  }
  if (email === sender.email) {
    throw new BadRequestException('You cannot invite yourself');
  }

  try {
    return await invite(prisma, sender.id, email, entries);
  } catch (error) {
    // Someone else created the same stub or entry in between; the second pass
    // finds it.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      return invite(prisma, sender.id, email, entries);
    }
    throw error;
  }
}

async function invite(
  prisma: PrismaService,
  senderId: string,
  email: string,
  entries: InvitationEntries,
): Promise<Invitation> {
  const invitee = await prisma.user.findUnique({ where: { email } });
  const existing = invitee && (await entries.find(invitee.id));
  if (invitee && existing) {
    requireNotFinal(existing.status);
    return { userId: invitee.id, email, status: existing.status };
  }

  return prisma.$transaction(async (tx) => {
    await lockRow(tx, 'users', senderId);
    const sent = await tx.invitationSend.count({
      where: { senderId, sentAt: { gt: new Date(Date.now() - DAY_MS) } },
    });
    if (sent >= LIMITS.invitationsPerDay) {
      throw new LimitReachedException(
        'invitationsPerDay',
        `You can send ${LIMITS.invitationsPerDay} invitations a day. Try again tomorrow.`,
      );
    }

    // Never touches an existing row: this address is the Owner's claim, not
    // the invitee's.
    const user = await tx.user.upsert({
      where: { email },
      update: {},
      create: { email },
    });
    const entry = await entries.create(tx, user.id, email);
    await tx.invitationSend.create({ data: { senderId } });
    return { userId: user.id, email, status: entry.status };
  });
}
