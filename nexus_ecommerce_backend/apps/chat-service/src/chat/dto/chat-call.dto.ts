import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsObject } from 'class-validator';

export type ChatCallSignalType = 'OFFER' | 'ANSWER' | 'ICE_CANDIDATE';

export class ChatCallSignalDto {
  @ApiProperty({
    enum: ['OFFER', 'ANSWER', 'ICE_CANDIDATE'],
    example: 'OFFER',
    description: 'WebRTC signaling message type.',
  })
  @IsIn(['OFFER', 'ANSWER', 'ICE_CANDIDATE'])
  signalType!: ChatCallSignalType;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    example: { type: 'offer', sdp: 'v=0...' },
    description:
      'SDP description or ICE candidate object; maximum encoded size is 16 KiB.',
  })
  @IsObject()
  payload!: Record<string, unknown>;
}
