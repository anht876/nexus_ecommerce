import { Module } from '@nestjs/common';
import { UserContactsService } from './user-contacts.service.js';

/**
 * Contact book module (NEB-75). Exported for the channels layer (email
 * recipient resolution) and for the UserRegistered handler wiring.
 */
@Module({
  providers: [UserContactsService],
  exports: [UserContactsService],
})
export class ContactsModule {}
