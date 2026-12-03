import type { IdentityApiError } from "../types/apiType";

const codeMessages: Record<string, string> = {
  USER_NOT_FOUND:
    "Không tìm thấy tài khoản này. Danh sách có thể đã thay đổi, vui lòng tải lại.",
  EMAIL_ALREADY_EXISTS:
    "Địa chỉ email này đã được sử dụng. Vui lòng chọn email khác.",
  SELLER_REQUEST_NOT_FOUND:
    "Yêu cầu này đã được người khác xử lý trước đó. Danh sách sẽ tự động làm mới.",
  SELLER_REQUEST_NOT_PENDING:
    "Yêu cầu này đã được người khác xử lý trước đó. Danh sách sẽ tự động làm mới.",
  SELLER_ROLE_REQUIRES_APPROVED_APPLICATION:
    "Hồ sơ người bán cần được chấp thuận trước khi cấp quyền bán hàng.",
};

/** Turn an API failure into copy that is safe to show a support agent. */
export function describeApiError(error: unknown, fallback: string): string {
  const apiError = error as IdentityApiError | undefined;

  if (apiError?.code && codeMessages[apiError.code]) {
    return codeMessages[apiError.code];
  }

  switch (apiError?.status) {
    case 400:
      return "Thông tin chưa hợp lệ. Vui lòng kiểm tra lại các trường đã nhập.";
    case 401:
      return "Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.";
    case 403:
      return "Bạn không được cấp quyền thực hiện thao tác này.";
    case 404:
    case 409:
      return "Yêu cầu này đã được người khác xử lý trước đó. Danh sách sẽ tự động làm mới.";
    case 429:
      return "Bạn đã thao tác quá nhanh. Vui lòng chờ một lát rồi thử lại.";
    case 503:
    case 504:
      return "Hệ thống đang tạm thời không phản hồi. Vui lòng thử lại sau.";
    default:
      return fallback;
  }
}

export function isSessionError(error: unknown): boolean {
  return (error as IdentityApiError | undefined)?.status === 401;
}

export function isForbiddenError(error: unknown): boolean {
  return (error as IdentityApiError | undefined)?.status === 403;
}

export function isSellerApplicationRace(error: unknown): boolean {
  const status = (error as IdentityApiError | undefined)?.status;
  return status === 404 || status === 409;
}
