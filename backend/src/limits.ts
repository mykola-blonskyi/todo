import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

// business-rules.md Rule 30. frontend/src/shared/lib/limits.ts holds the same
// numbers; change both together.
export const LIMITS = {
  titleLength: 200, // List, Task, ListTemplate title, every checklist entry, Category name
  commentLength: 2000,
  tasksPerList: 500,
  checklistEntries: 500, // ListTemplate.taskTitles length
  listsPerUser: 200, // owned, archived ones not counted
  templatesPerUser: 50,
  invitationsPerDay: 20, // List and template invitations created, per rolling 24 hours
  requestsPerMinute: 300,
} as const;

export type LimitName = keyof typeof LIMITS;

// Not Rule 30 limits: they bound how much work one HTTP request can ask for.
export const MAX_FIELDS_PER_OPERATION = 1000;
export const MAX_BULK_IDS = 500;

// AppModule's formatError turns this into extensions.code LIMIT_REACHED.
export class LimitReachedException extends BadRequestException {
  constructor(
    readonly limit: LimitName,
    message = `Limit reached: ${limit}`,
  ) {
    super(message);
  }
}

export function requireMaxLength(
  value: string,
  limit: 'titleLength' | 'commentLength',
  what: string,
  current?: string,
) {
  // An unchanged value passes, so content from before the limit stays editable.
  if (value !== current && value.length > LIMITS[limit]) {
    throw new LimitReachedException(
      limit,
      `${what} must be at most ${LIMITS[limit]} characters`,
    );
  }
  return value;
}

// Locks the parent row until the transaction ends, so parallel creates under
// the same parent count one after another and a cap holds exactly. NO KEY
// UPDATE still serializes those counts, but leaves the row's foreign-key share
// lock free, so two Owners inviting each other at once do not deadlock.
export async function lockRow(
  tx: Prisma.TransactionClient,
  table: 'users' | 'lists',
  id: string,
) {
  const rows = await tx.$queryRaw<
    unknown[]
  >`SELECT 1 FROM ${Prisma.raw(`"${table}"`)} WHERE id = ${id} FOR NO KEY UPDATE`;
  // Deleted since the caller's ownership check: counting an empty parent
  // would pass, then the insert would fail on its foreign key.
  if (rows.length === 0) {
    throw new NotFoundException(
      table === 'users' ? 'User not found' : 'List not found',
    );
  }
}
