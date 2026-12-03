import { Injectable } from '@nestjs/common';

@Injectable()
export class CommerceServiceService {
  getHello(): string {
    return 'Hello World!';
  }
}
