import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { GoogleCalendarModule } from '../google-calendar/google-calendar.module';
import { AccountService } from './account.service';
import { AccountResolver } from './account.resolver';

@Module({
  imports: [UsersModule, GoogleCalendarModule],
  providers: [AccountService, AccountResolver],
})
export class AccountModule {}
