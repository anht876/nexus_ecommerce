/** Gom lỗi Yup (`abortEarly: false`) thành map `field -> message`, giữ lỗi đầu tiên của mỗi field. */
export function collectFieldErrors<K extends string>(
  error: unknown,
): Partial<Record<K, string>> {
  const errors: Partial<Record<K, string>> = {};
  if (error instanceof Error && "inner" in error) {
    const validationError = error as {
      inner?: Array<{ path?: string; message: string }>;
    };
    validationError.inner?.forEach((item) => {
      if (item.path && !errors[item.path as K]) {
        errors[item.path as K] = item.message;
      }
    });
  }
  return errors;
}
