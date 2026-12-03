import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateConversationDto {
  @IsUUID('4')
  participantId!: string;

  @IsOptional()
  @IsUUID('4')
  productId?: string;

  /** Required only when the caller and recipient both have BUYER and SELLER roles. */
  @IsOptional()
  @Matches(/^(BUYER|SELLER)$/)
  asRole?: 'BUYER' | 'SELLER';
}

export class ListConversationsDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  includeArchived = false;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class ListMessagesDto {
  @IsOptional()
  @IsUUID('4')
  before?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;
}

export class SendMessageDto {
  @IsString()
  @MaxLength(5000)
  content!: string;

  @IsOptional()
  @IsIn(['TEXT', 'EMOJI'])
  messageType?: 'TEXT' | 'EMOJI';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9._:-]+$/)
  clientMessageId?: string;
}

export class UploadMessageDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  caption?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9._:-]+$/)
  clientMessageId?: string;
}

export class ShareProductMessageDto {
  @IsUUID('4')
  productId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  content?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Matches(/^[A-Za-z0-9._:-]+$/)
  clientMessageId?: string;
}

export class EditMessageDto {
  @IsString()
  @MaxLength(5000)
  content!: string;
}
