import {
  Args,
  Mutation,
  Parent,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { User } from '../users/user.model';
import { GoogleCalendarService } from './google-calendar.service';
import { UsersService } from '../users/users.service';
import { CurrentUser } from '../identity/current-user.decorator';
import type { Identity } from '../identity/identity.types';
import { DEMO_EMAIL, NotForDemo } from '../identity/demo-identity';

// Contributes a field to User (owned by UsersModule) without UsersModule
// needing to import this module back - see google-calendar.module.ts.
@Resolver(() => User)
export class GoogleCalendarResolver {
  constructor(
    private readonly googleCalendarService: GoogleCalendarService,
    private readonly usersService: UsersService,
  ) {}

  @ResolveField(() => Boolean)
  googleCalendarConnected(@Parent() user: User) {
    return this.googleCalendarService.isConnected(user.id);
  }

  // Stays true alongside googleCalendarConnected: the connection still
  // exists, it just can't be used until the User reconnects (Rule 29).
  @ResolveField(() => Boolean)
  googleCalendarNeedsReconnect(@Parent() user: User) {
    return this.googleCalendarService.needsReconnect(user.id);
  }

  // Whether the Rule 33 gate is open, so Settings can warn that a Disconnect
  // cannot be undone while it is closed.
  @ResolveField(() => Boolean)
  googleCalendarVerified() {
    return this.googleCalendarService.isVerified();
  }

  @ResolveField(() => Boolean)
  googleCalendarAvailable(@Parent() user: User) {
    if (user.email === DEMO_EMAIL) {
      return false;
    }
    return this.googleCalendarService.canConnect(user.id);
  }

  @Mutation(() => Boolean)
  @NotForDemo()
  async connectGoogleCalendar(
    @CurrentUser() identity: Identity,
    @Args('code') code: string,
    @Args('redirectUri') redirectUri: string,
  ) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    await this.googleCalendarService.connect(user.id, code, redirectUri);
    return true;
  }

  // Always true, even when nothing was connected or Google refused (Rule 27).
  @Mutation(() => Boolean)
  async disconnectGoogleCalendar(@CurrentUser() identity: Identity) {
    const user = await this.usersService.findOrCreateByIdentity(identity);
    return this.googleCalendarService.disconnect(user.id);
  }
}
