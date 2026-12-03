import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BuyerOrderDetail,
  BuyerOrderSummary,
  OrderFilterState,
} from "../types/orderType";
import {
  cancelOrder,
  completePayment,
  generateInvoice,
  getInvoiceByOrder,
  getOrderById,
  getOrders,
  submitRating,
} from "../api/buyerOrderApi";
import type {
  BuyerOrderInvoice,
  BuyerOrderListQuery,
} from "../types/orderApiType";
import type { BuyerPaymentMethod } from "../types/paymentType";
import { useToast } from "../components/ToastProvider";
import { CancelOrderDialog } from "../components/orders/CancelOrderDialog";
import { InvoicePreviewDialog } from "../components/orders/InvoicePreviewDialog";
import { PaymentDialog } from "../components/orders/PaymentDialog";
import { RatingDialog } from "../components/orders/RatingDialog";
import { BuyerOrderDetailView } from "./BuyerOrderDetailView";
import { BuyerOrderHistoryView } from "./BuyerOrderHistoryView";
import { isPaymentExpired } from "../utils/orderFormatters";

const getUserErrorMessage = (error: unknown, fallback: string) => {
  if (!(error instanceof Error) || !error.message) return fallback;
  return /backend|frontend|\bapi\b|endpoint|database|\bsql\b|exception|stack trace|payload|\b500\b|uuid|BUYER_ORDER_INVALID|AUCTION_INVALID/i.test(
    error.message,
  )
    ? fallback
    : error.message;
};

const DEFAULT_FILTERS: OrderFilterState = {
  status: "ALL",
  searchQuery: "",
  timeRange: "ALL",
  sortBy: "NEWEST",
};

function buildDateRange(timeRange: OrderFilterState["timeRange"]) {
  if (timeRange === "ALL") return {};

  const endDate = new Date();
  const startDate = new Date(endDate);
  if (timeRange === "LAST_30_DAYS") startDate.setDate(startDate.getDate() - 30);
  if (timeRange === "LAST_3_MONTHS")
    startDate.setMonth(startDate.getMonth() - 3);
  if (timeRange === "THIS_YEAR") startDate.setMonth(0, 1);

  const dateString = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

  return {
    startDate: dateString(startDate),
    endDate: dateString(endDate),
  };
}

type OrdersViewProps = {
  selectedOrderId: string | null;
  onOpenOrder: (orderId: string | undefined) => void;
  onNavigateHome: () => void;
};

type DialogState = {
  payment: BuyerOrderDetail | null;
  cancel: BuyerOrderDetail | null;
  rating: BuyerOrderDetail | null;
  invoice: BuyerOrderDetail | null;
};

const EMPTY_DIALOGS: DialogState = {
  payment: null,
  cancel: null,
  rating: null,
  invoice: null,
};

export function BuyerOrdersView({
  selectedOrderId,
  onOpenOrder,
  onNavigateHome,
}: OrdersViewProps) {
  const { success, error: showError, info } = useToast();
  const [orders, setOrders] = useState<BuyerOrderSummary[]>([]);
  const [listMeta, setListMeta] = useState({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });
  const [page, setPage] = useState(1);
  const [selectedOrder, setSelectedOrder] = useState<BuyerOrderDetail | null>(
    null,
  );
  const detailRequestId = useRef(0);
  const selectedOrderIdRef = useRef(selectedOrderId);
  selectedOrderIdRef.current = selectedOrderId;
  const listRequestId = useRef(0);
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [isLoading, setIsLoading] = useState(true);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [dialogs, setDialogs] = useState(EMPTY_DIALOGS);
  const [invoice, setInvoice] = useState<BuyerOrderInvoice | null>(null);
  const [pendingDialog, setPendingDialog] = useState<
    "payment" | "rating" | null
  >(null);

  const loadOrders = useCallback(() => {
    const requestId = ++listRequestId.current;
    const statuses =
      filters.status === "ALL"
        ? undefined
        : filters.status === "REFUND_GROUP"
          ? ["CANCELLATION_PENDING", "PARTIALLY_REFUNDED", "REFUNDED"]
          : [
              {
                PENDING_PAYMENT: "PENDING_PAYMENT",
                PAID: "PAID",
                PROCESSING: "PROCESSING",
                SHIPPING: "SHIPPED",
                DELIVERED: "COMPLETED",
                CANCELLED: "CANCELLED",
                REFUND_PENDING: ["CANCELLATION_PENDING", "PARTIALLY_REFUNDED"],
                REFUNDED: ["REFUNDED"],
              }[filters.status],
            ].flat();
    const timeRange = buildDateRange(filters.timeRange);
    const query: BuyerOrderListQuery = {
      page,
      limit: 20,
      sort: filters.sortBy,
      ...(statuses ? { status: statuses } : {}),
      ...timeRange,
    };

    setIsLoading(true);
    setErrorMessage(null);
    getOrders(query)
      .then((response) => {
        if (requestId !== listRequestId.current) return;
        setOrders(response.items);
        setListMeta(response.meta);
        if (response.meta.totalPages > 0 && page > response.meta.totalPages) {
          setPage(response.meta.totalPages);
        }
      })
      .catch((error: unknown) => {
        if (requestId !== listRequestId.current) return;
        setErrorMessage(
          getUserErrorMessage(error, "Không thể tải danh sách đơn hàng."),
        );
      })
      .finally(() => {
        if (requestId === listRequestId.current) setIsLoading(false);
      });
  }, [filters.sortBy, filters.status, filters.timeRange, page]);

  const loadDetail = useCallback((orderId: string) => {
    const requestId = ++detailRequestId.current;
    selectedOrderIdRef.current = orderId;
    setSelectedOrder(null);
    setIsDetailLoading(true);
    setDetailError(null);
    getOrderById(orderId)
      .then((detail) => {
        if (
          requestId !== detailRequestId.current ||
          selectedOrderIdRef.current !== orderId
        ) {
          return;
        }
        setSelectedOrder(detail);
        if (!detail) setDetailError("Không tìm thấy đơn hàng.");
      })
      .catch((error: unknown) => {
        if (
          requestId !== detailRequestId.current ||
          selectedOrderIdRef.current !== orderId
        ) {
          return;
        }
        setDetailError(
          getUserErrorMessage(error, "Không thể tải thông tin đơn hàng."),
        );
      })
      .finally(() => {
        if (requestId === detailRequestId.current) setIsDetailLoading(false);
      });
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    if (selectedOrderId) {
      loadDetail(selectedOrderId);
    } else {
      detailRequestId.current += 1;
      selectedOrderIdRef.current = null;
      setSelectedOrder(null);
      setIsDetailLoading(false);
      setDetailError(null);
      setPendingDialog(null);
      setDialogs(EMPTY_DIALOGS);
    }
  }, [loadDetail, selectedOrderId]);

  useEffect(() => {
    if (
      !pendingDialog ||
      !selectedOrder ||
      selectedOrder.id !== selectedOrderId
    ) {
      return;
    }

    setDialogs((current) => ({
      ...current,
      [pendingDialog]: selectedOrder,
    }));
    setPendingDialog(null);
  }, [pendingDialog, selectedOrder, selectedOrderId]);

  const openPendingDialog = (dialog: "payment" | "rating", orderId: string) => {
    setPendingDialog(dialog);
    onOpenOrder(orderId);
  };

  const updateOrder = (detail: BuyerOrderDetail) => {
    setSelectedOrder(detail);
    setOrders((current) =>
      current.map((order) =>
        order.id === detail.id ? summaryOf(detail) : order,
      ),
    );
  };

  const runMutation = (
    action: () => Promise<BuyerOrderDetail>,
    message: string,
  ) => {
    setPendingDialog(null);
    setIsSubmitting(true);
    action()
      .then((detail) => {
        updateOrder(detail);
        setDialogs(EMPTY_DIALOGS);
        success(message);
      })
      .catch((error: unknown) => {
        showError(getUserErrorMessage(error, "Không thể cập nhật đơn hàng."));
      })
      .finally(() => setIsSubmitting(false));
  };

  const cancelSelectedOrder = (orderId: string, reason: string) => {
    setIsSubmitting(true);
    cancelOrder(orderId, reason)
      .then(() => {
        setDialogs(EMPTY_DIALOGS);
        setSelectedOrder(null);
        setDetailError(null);
        onOpenOrder(undefined);
        loadOrders();
        success("Đã hủy đơn hàng.");
      })
      .catch((error: unknown) => {
        showError(getUserErrorMessage(error, "Không thể hủy đơn hàng."));
      })
      .finally(() => setIsSubmitting(false));
  };

  const openInvoice = (order: BuyerOrderDetail) => {
    setDialogs((current) => ({ ...current, invoice: order }));
    setInvoice(null);
    if (order.paymentStatus !== "PAID") {
      setIsSubmitting(false);
      info(
        "Biên nhận sẽ có sau khi thanh toán được xác nhận. Với đơn thanh toán khi nhận hàng, vui lòng chờ giao hàng và xác nhận đã thu tiền.",
      );
      return;
    }
    setIsSubmitting(true);
    getInvoiceByOrder(order.id)
      .then((nextInvoice) =>
        nextInvoice ? nextInvoice : generateInvoice(order.id),
      )
      .then((nextInvoice) => {
        setInvoice(nextInvoice);
        if (!nextInvoice.downloadUrl) {
          info("Biên nhận đang được chuẩn bị.");
        }
      })
      .catch((error: unknown) => {
        showError(getUserErrorMessage(error, "Không thể tải biên nhận."));
      })
      .finally(() => setIsSubmitting(false));
  };

  return (
    <>
      {selectedOrderId ? (
        <BuyerOrderDetailView
          order={selectedOrder}
          isLoading={isDetailLoading}
          errorMessage={detailError}
          onBack={() => onOpenOrder(undefined)}
          onNavigateHome={onNavigateHome}
          onRetry={() => loadDetail(selectedOrderId)}
          onOpenPayment={(order) => {
            if (isPaymentExpired(order.paymentDeadline)) {
              showError(
                "Thời hạn thanh toán đã hết. Đơn hàng không còn nhận thanh toán trực tuyến.",
              );
              return;
            }
            setDialogs((current) => ({ ...current, payment: order }));
          }}
          onOpenCancel={(order) =>
            setDialogs((current) => ({ ...current, cancel: order }))
          }
          onOpenRating={(order) =>
            setDialogs((current) => ({ ...current, rating: order }))
          }
          onReorder={() => info("Tính năng mua lại sẽ sớm được cập nhật.")}
          onViewInvoice={openInvoice}
          onCopyTracking={(code) => {
            navigator.clipboard
              ?.writeText(code)
              .then(() => info("Đã sao chép mã vận đơn."))
              .catch(() => info(`Mã vận đơn: ${code}`));
          }}
        />
      ) : (
        <BuyerOrderHistoryView
          orders={orders}
          page={page}
          meta={listMeta}
          isLoading={isLoading}
          errorMessage={errorMessage}
          filters={filters}
          onFiltersChange={(next) => {
            setFilters((current) => ({ ...current, ...next }));
            if (next.status || next.timeRange || next.sortBy) setPage(1);
          }}
          onPageChange={setPage}
          onResetFilters={() => {
            setFilters(DEFAULT_FILTERS);
            setPage(1);
          }}
          onRetry={loadOrders}
          onOpenDetail={(orderId) => onOpenOrder(orderId)}
          onPayNow={(order) => {
            if (isPaymentExpired(order.paymentDeadline)) {
              showError(
                "Thời hạn thanh toán đã hết. Đơn hàng không còn nhận thanh toán trực tuyến.",
              );
              return;
            }
            openPendingDialog("payment", order.id);
          }}
          onRateOrder={(order) => openPendingDialog("rating", order.id)}
          onReorder={() => info("Tính năng mua lại sẽ sớm được cập nhật.")}
          onNavigateHome={onNavigateHome}
        />
      )}

      <PaymentDialog
        isOpen={Boolean(dialogs.payment)}
        orderCode={dialogs.payment?.orderCode || ""}
        totalAmount={dialogs.payment?.totalAmount || 0}
        defaultMethod={dialogs.payment?.paymentMethod}
        allowCashOnDelivery={
          dialogs.payment?.shippingStatusLabel === "Đã giao" &&
          dialogs.payment.paymentStatus !== "PAID" &&
          !dialogs.payment.isAuctionOrder
        }
        isSubmitting={isSubmitting}
        onClose={() => setDialogs((current) => ({ ...current, payment: null }))}
        onConfirm={(method: BuyerPaymentMethod) =>
          dialogs.payment &&
          runMutation(
            () => completePayment(dialogs.payment!.id, method),
            method === "CASH_ON_DELIVERY"
              ? "Đã ghi nhận thanh toán sau khi nhận hàng."
              : "Đã tạo yêu cầu thanh toán.",
          )
        }
      />
      <CancelOrderDialog
        isOpen={Boolean(dialogs.cancel)}
        orderCode={dialogs.cancel?.orderCode || ""}
        isSubmitting={isSubmitting}
        onClose={() => setDialogs((current) => ({ ...current, cancel: null }))}
        onConfirm={(reason) =>
          dialogs.cancel && cancelSelectedOrder(dialogs.cancel.id, reason)
        }
      />
      <RatingDialog
        isOpen={Boolean(dialogs.rating)}
        orderCode={dialogs.rating?.orderCode || ""}
        sellerName={dialogs.rating?.sellerName || ""}
        productName={dialogs.rating?.firstProductName || ""}
        isSubmitting={isSubmitting}
        onClose={() => setDialogs((current) => ({ ...current, rating: null }))}
        onSubmit={(rating, comment) =>
          dialogs.rating &&
          runMutation(
            () => submitRating(dialogs.rating!.id, rating, comment),
            "Đã gửi đánh giá.",
          )
        }
      />
      <InvoicePreviewDialog
        isOpen={Boolean(dialogs.invoice)}
        order={dialogs.invoice}
        invoice={invoice}
        isLoading={isSubmitting && !invoice}
        paymentConfirmed={dialogs.invoice?.paymentStatus === "PAID"}
        onClose={() => {
          setDialogs((current) => ({ ...current, invoice: null }));
          setInvoice(null);
        }}
        onDownload={() => {
          if (invoice?.downloadUrl) {
            window.location.assign(invoice.downloadUrl);
          }
        }}
      />
    </>
  );
}

function summaryOf(detail: BuyerOrderDetail): BuyerOrderSummary {
  return {
    ...detail,
    previewItems: detail.previewItems.map((item) => ({ ...item })),
  };
}
