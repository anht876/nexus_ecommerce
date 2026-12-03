import { registerDecorator, ValidationOptions } from 'class-validator';

/** Validates a YYYY-MM-DD date string that is today or earlier. */
export function IsDateNotInFuture(validationOptions?: ValidationOptions) {
  return (target: object, propertyName: string) => {
    registerDecorator({
      name: 'isDateNotInFuture',
      target: target.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
            return false;
          const parsed = new Date(`${value}T00:00:00.000Z`);
          if (
            Number.isNaN(parsed.getTime()) ||
            parsed.toISOString().slice(0, 10) !== value
          )
            return false;
          const today = new Date().toISOString().slice(0, 10);
          return value <= today;
        },
        defaultMessage(): string {
          return 'date must be a valid date in the past or today';
        },
      },
    });
  };
}
