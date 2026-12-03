import { Global, Module } from '@nestjs/common';
import { IdentityRealtimePublisher } from './identity-realtime.publisher.js';

@Global()
@Module({
  providers: [IdentityRealtimePublisher],
  exports: [IdentityRealtimePublisher],
})
export class IdentityRealtimeModule {}
