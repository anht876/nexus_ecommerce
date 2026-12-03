import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsDateString,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsDateNotInFuture } from '../../common/is-date-not-in-future.validator.js';

export class UpdateProfileDto {
  @ApiProperty({ example: 'Nguyen Van An' })
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  fullName!: string;

  @ApiProperty({ example: '2000-05-20', format: 'date' })
  @IsDateString({ strict: true })
  @IsDateNotInFuture()
  dateOfBirth!: string;

  @ApiProperty({ enum: ['MALE', 'FEMALE', 'OTHER', 'UNSPECIFIED'] })
  @IsIn(['MALE', 'FEMALE', 'OTHER', 'UNSPECIFIED'])
  gender!: string;

  @ApiProperty({ example: 'Ho Chi Minh City, Vietnam' })
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  address!: string;

  @ApiProperty({ example: 'buyer01@nexus.local' })
  @IsEmail()
  @MaxLength(320)
  email!: string;
}

export class CreateUserDto {
  @ApiProperty({ example: 'buyer01@nexus.local' })
  @IsEmail()
  @MaxLength(320)
  email!: string;
  @ApiProperty({ example: '0912345678' })
  @IsString()
  @Matches(/^\+?[0-9]{8,15}$/)
  phone!: string;
  @ApiProperty({ example: 'Nguyen Van An' })
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  fullName!: string;
  @ApiProperty({ example: '079098001234' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  identityNumber!: string;
  @ApiProperty({ enum: ['MALE', 'FEMALE', 'OTHER', 'UNSPECIFIED'] })
  @IsIn(['MALE', 'FEMALE', 'OTHER', 'UNSPECIFIED'])
  gender!: string;
  @ApiProperty({ example: 'Ho Chi Minh City, Vietnam' })
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  address!: string;
  @ApiProperty({ example: '2000-05-20', format: 'date' })
  @IsDateString({ strict: true })
  @IsDateNotInFuture()
  dateOfBirth!: string;
  @ApiProperty({ example: 'NexusUser123', format: 'password' })
  @IsString()
  @MinLength(8)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/)
  password!: string;
}

export class UpdateUserDto extends UpdateProfileDto {
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE', 'SUSPENDED'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE', 'SUSPENDED'])
  status?: string;
}

export class AdminChangePasswordDto {
  @ApiProperty({ example: 'NexusUser123', format: 'password' })
  @IsString()
  @MinLength(8)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/)
  newPassword!: string;
}

export class AssignRolesDto {
  @ApiProperty({
    type: [String],
    example: ['uuid-of-buyer-role'],
    description: 'Replace the user role set with these role IDs',
  })
  @IsArray()
  @IsUUID('4', { each: true })
  roleIds!: string[];
}

export class ListUsersQueryDto {
  @ApiPropertyOptional({
    example: 'Nguyen',
    maxLength: 200,
    description:
      'Search case-insensitively across full name, email and phone. `query` is also accepted as an alias.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({
    example: 'buyer@nexus.local',
    maxLength: 200,
    description: 'Alias of `search`; searches full name, email and phone.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  query?: string;

  @ApiPropertyOptional({ example: 'ACTIVE' })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE', 'SUSPENDED', 'DELETED'])
  status?: string;
  @ApiPropertyOptional({ example: 'FEMALE' })
  @IsOptional()
  @IsIn(['MALE', 'FEMALE', 'OTHER', 'UNSPECIFIED'])
  gender?: string;
  @ApiPropertyOptional({
    example: 1,
    default: 1,
    minimum: 1,
    description: '1-based page number. Defaults to 1.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
  @ApiPropertyOptional({
    example: 20,
    default: 10,
    minimum: 1,
    maximum: 100,
    description:
      'Number of users per page requested by the client. Defaults to 10; allowed range is 1–100.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
  @ApiPropertyOptional({
    example: 'fullName',
    enum: ['fullName', 'email', 'phone', 'createdAt', 'status'],
  })
  @IsOptional()
  @IsIn(['fullName', 'email', 'phone', 'createdAt', 'status'])
  sortBy?: string;
  @ApiPropertyOptional({ example: 'ASC', enum: ['ASC', 'DESC'] })
  @IsOptional()
  @IsIn(['ASC', 'DESC'])
  sortOrder?: 'ASC' | 'DESC';
}
