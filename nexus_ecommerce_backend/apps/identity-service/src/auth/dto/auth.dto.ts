import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { IsDateNotInFuture } from '../../common/is-date-not-in-future.validator.js';

export class RegisterDto {
  @ApiProperty({ example: 'buyer01@nexus.local' })
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @ApiProperty({ example: '0912345678' })
  @IsString()
  @Matches(/^\+?[0-9]{8,15}$/, {
    message: 'phone must contain 8-15 digits and may start with +',
  })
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

  @ApiProperty({
    enum: ['MALE', 'FEMALE', 'OTHER', 'UNSPECIFIED'],
    example: 'UNSPECIFIED',
  })
  @IsIn(['MALE', 'FEMALE', 'OTHER', 'UNSPECIFIED'])
  gender!: string;

  @ApiProperty({ example: 'Ho Chi Minh City, Vietnam' })
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  address!: string;

  @ApiProperty({ example: '2000-05-20', format: 'date' })
  @IsDateString()
  @IsDateNotInFuture({ message: 'dateOfBirth must be in the past or today' })
  dateOfBirth!: string;

  @ApiProperty({ example: 'NexusUser123', format: 'password', minLength: 8 })
  @IsString()
  @MinLength(8)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/, {
    message: 'password must contain uppercase, lowercase and a number',
  })
  password!: string;

  @ApiPropertyOptional({ example: 'Chrome on Windows' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  deviceInfo?: string;
}

export class LoginDto {
  @ApiProperty({
    example: 'admin@nexus.local',
    description: 'Email or phone number',
  })
  @IsString()
  @MinLength(1)
  username!: string;

  @ApiProperty({ example: 'ChangeMe123!', format: 'password' })
  @IsString()
  @MinLength(1)
  password!: string;

  @ApiPropertyOptional({ example: 'Chrome on Windows' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  deviceInfo?: string;
}

export class RefreshDto {
  @ApiProperty({
    description: 'Opaque refresh token returned from login/refresh',
  })
  @IsString()
  @MinLength(32)
  refreshToken!: string;
}

export class LogoutDto {
  @ApiPropertyOptional({
    description: 'Optional current refresh token to revoke too',
  })
  @IsOptional()
  @IsString()
  refreshToken?: string;
}

export class ForgotPasswordDto {
  @ApiProperty({ example: 'buyer01@nexus.local' })
  @IsEmail()
  email!: string;
}

export class ResetPasswordDto {
  @ApiProperty({ example: 'buyer01@nexus.local' })
  @IsEmail()
  email!: string;

  @ApiProperty({ description: 'One-time reset token delivered by email' })
  @IsString()
  @MinLength(32)
  resetToken!: string;

  @ApiProperty({ example: 'NewNexus123', format: 'password' })
  @IsString()
  @MinLength(8)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/, {
    message: 'newPassword must contain uppercase, lowercase and a number',
  })
  newPassword!: string;
}
