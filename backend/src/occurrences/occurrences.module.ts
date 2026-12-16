import { Module } from '@nestjs/common';
import { OccurrencesService } from './occurrences.service';
import { OccurrenceSpawnCron } from './occurrence-spawn.cron';

@Module({
  providers: [OccurrencesService, OccurrenceSpawnCron],
  exports: [OccurrencesService],
})
export class OccurrencesModule {}
