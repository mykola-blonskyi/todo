import { BadRequestException, Logger, NotFoundException } from '@nestjs/common';
import { BulkDeleteResult } from './bulk-delete-result.model';
import { MAX_BULK_IDS } from '../limits';

export async function bulkDelete(
  ids: string[],
  deleteOne: (id: string) => Promise<unknown>,
  logging: { logger: Logger; entity: string },
): Promise<BulkDeleteResult> {
  const unique = new Set(ids);
  if (unique.size > MAX_BULK_IDS) {
    throw new BadRequestException(
      `At most ${MAX_BULK_IDS} ids can be deleted at once`,
    );
  }

  const deletedIds: string[] = [];
  const failedIds: string[] = [];

  for (const id of unique) {
    try {
      await deleteOne(id);
      deletedIds.push(id);
    } catch (error) {
      if (!(error instanceof NotFoundException)) {
        logging.logger.error(
          `Bulk delete failed for ${logging.entity} ${id}`,
          error instanceof Error ? error.stack : undefined,
        );
      }
      failedIds.push(id);
    }
  }

  return { deletedIds, failedIds };
}
