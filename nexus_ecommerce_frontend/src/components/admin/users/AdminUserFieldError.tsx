type Props = {
  id?: string;
  message?: string;
};

export function AdminUserFieldError({ id, message }: Props) {
  return message ? (
    <p id={id} className="mt-1 text-red-500" role="alert">
      {message}
    </p>
  ) : null;
}
