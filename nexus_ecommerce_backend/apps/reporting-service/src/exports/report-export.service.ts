import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import {
  CreateExportJobDto,
  ExportJobsQueryDto,
} from './dto/export-job.dto.js';

export interface ReportExportJobRow {
  id: string;
  job_type: string;
  requested_by: string;
  parameters: Record<string, any>;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  storage_ref: string | null;
  download_token: string | null;
  expires_at: Date | string | null;
  file_url: string | null;
  file_format: 'CSV' | 'JSON';
  row_count: number;
  retry_count: number;
  max_retries: number;
  error_message: string | null;
  created_at: Date | string;
  started_at: Date | string | null;
  completed_at: Date | string | null;
}

const MAX_ROW_LIMIT = 50000;
const MAX_DATE_RANGE_DAYS = 90;
const SIGNED_URL_TTL_MS = 15 * 60 * 1000; // 15 minutes

@Injectable()
export class ReportExportService {
  private readonly logger = new Logger(ReportExportService.name);
  // Storage cache for exported file contents by storageRef
  private readonly artifactStorage = new Map<string, string>();

  constructor(private readonly db: DataSource) {}

  /**
   * Validate parameters: row limit cap, date range, chronological order.
   */
  validateExportParameters(dto: CreateExportJobDto): void {
    const params = dto.parameters ?? {};

    // 1. Row limit check (max 50,000)
    if (params.rowLimit && params.rowLimit > MAX_ROW_LIMIT) {
      throw new BadRequestException({
        code: 'ROW_LIMIT_EXCEEDED',
        message: `Requested row limit of ${params.rowLimit} exceeds maximum cap of ${MAX_ROW_LIMIT} rows.`,
      });
    }

    // 2. Date format check (YYYY-MM-DD)
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (params.fromDate && !dateRegex.test(params.fromDate)) {
      throw new BadRequestException({
        code: 'DATE_RANGE_INVALID',
        message: 'fromDate must be in YYYY-MM-DD format.',
      });
    }

    if (params.toDate && !dateRegex.test(params.toDate)) {
      throw new BadRequestException({
        code: 'DATE_RANGE_INVALID',
        message: 'toDate must be in YYYY-MM-DD format.',
      });
    }

    // 3. Chronological order & 90-day large range cap
    if (params.fromDate && params.toDate) {
      const from = new Date(params.fromDate);
      const to = new Date(params.toDate);

      if (from > to) {
        throw new BadRequestException({
          code: 'DATE_RANGE_INVALID',
          message: 'fromDate cannot be after toDate.',
        });
      }

      const diffDays = Math.round(
        (to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24),
      );
      if (diffDays > MAX_DATE_RANGE_DAYS) {
        throw new BadRequestException({
          code: 'DATE_RANGE_EXCEEDS_CAP',
          message: `Date range of ${diffDays} days exceeds maximum cap of ${MAX_DATE_RANGE_DAYS} days.`,
        });
      }
    }
  }

  /**
   * Create a new export job and log audit record (WITHOUT raw CSV or sensitive data).
   */
  async createExportJob(
    dto: CreateExportJobDto,
    user?: { id?: string; email?: string },
  ): Promise<ReportExportJobRow> {
    this.validateExportParameters(dto);

    const id = randomUUID();
    const actorId = user?.id || dto.requestedBy || 'system';
    const actorEmail = user?.email || undefined;
    const format = dto.fileFormat || 'CSV';
    const params = dto.parameters ?? {};

    // 1. Create job record in PENDING state
    const rows = (await this.db.query(
      `INSERT INTO reporting.report_export_jobs (
         id, job_type, requested_by, parameters, status, file_format,
         retry_count, max_retries, created_at
       )
       VALUES ($1, $2, $3, $4::jsonb, 'PENDING', $5, 0, 3, NOW())
       RETURNING *`,
      [id, dto.jobType, actorId, JSON.stringify(params), format],
    )) as ReportExportJobRow[];

    const job = rows[0];

    // 2. Record Audit: EXPORT_REQUESTED (sanitized filters; NO raw CSV content logged)
    const auditId = randomUUID();
    await this.db.query(
      `INSERT INTO reporting.report_export_audits (
         id, export_job_id, actor_id, actor_email, action,
         report_type, filters, row_count, file_format, created_at
       )
       VALUES ($1, $2, $3, $4, 'EXPORT_REQUESTED', $5, $6::jsonb, 0, $7, NOW())`,
      [
        auditId,
        id,
        actorId,
        actorEmail,
        dto.jobType,
        JSON.stringify(this.sanitizeAuditFilters(params)),
        format,
      ],
    );

    // 3. Trigger async background processing
    setImmediate(() => {
      this.processExportJob(id).catch((err) => {
        this.logger.error(
          `Error in background processor for export ${id}: ${err.message}`,
        );
      });
    });

    return job;
  }

  /**
   * Query export jobs.
   */
  async getExportJobs(
    query: ExportJobsQueryDto,
  ): Promise<ReportExportJobRow[]> {
    const params: any[] = [];
    const conditions: string[] = [];

    if (query.status) {
      params.push(query.status);
      conditions.push(`status = $${params.length}`);
    }

    if (query.jobType) {
      params.push(query.jobType);
      conditions.push(`job_type = $${params.length}`);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    return (await this.db.query(
      `SELECT * FROM reporting.report_export_jobs ${whereClause} ORDER BY created_at DESC LIMIT 100`,
      params,
    )) as ReportExportJobRow[];
  }

  /**
   * Get single export job by ID.
   */
  async getExportJobById(id: string): Promise<ReportExportJobRow> {
    const rows = (await this.db.query(
      `SELECT * FROM reporting.report_export_jobs WHERE id = $1`,
      [id],
    )) as ReportExportJobRow[];

    if (rows.length === 0) {
      throw new NotFoundException(
        `Report export job with ID "${id}" was not found.`,
      );
    }

    return rows[0];
  }

  async getExportStatus(
    id: string,
    requesterId: string,
  ): Promise<Omit<ReportExportJobRow, 'download_token'>> {
    const rows = (await this.db.query(
      `SELECT * FROM reporting.report_export_jobs
       WHERE id = $1 AND requested_by = $2`,
      [id, requesterId],
    )) as ReportExportJobRow[];
    const job = rows[0];
    if (!job) {
      throw new NotFoundException({
        code: 'EXPORT_JOB_NOT_FOUND',
        message: 'Export job was not found.',
      });
    }

    const { download_token: downloadToken, ...status } = job;
    return {
      ...status,
      file_url:
        job.status === 'COMPLETED' && downloadToken
          ? `/reports/exports/${encodeURIComponent(id)}/download?token=${encodeURIComponent(downloadToken)}`
          : null,
    };
  }

  /**
   * Asynchronous background worker: queries read model, masks PII, builds CSV,
   * creates signed expiring download URL, and handles retry/failure.
   */
  async processExportJob(id: string): Promise<ReportExportJobRow> {
    await this.db.query(
      `UPDATE reporting.report_export_jobs
       SET status = 'PROCESSING', started_at = NOW()
       WHERE id = $1`,
      [id],
    );

    const job = await this.getExportJobById(id);

    try {
      const params = job.parameters ?? {};
      const rowLimit = Math.min(MAX_ROW_LIMIT, params.rowLimit ?? 5000);

      let csvContent = '';
      let rowCount = 0;

      if (job.job_type === 'DAILY_KPI') {
        const rows = await this.db.query(
          `SELECT * FROM reporting.daily_metrics ORDER BY metric_date DESC LIMIT $1`,
          [rowLimit],
        );
        rowCount = rows.length;
        csvContent = this.generateDailyKpiCsv(rows);
      } else if (
        job.job_type === 'ORDERS_SUMMARY' &&
        typeof params.sellerId === 'string'
      ) {
        const rows = await this.db.query(
          `SELECT date_window AS report_date,
                  currency AS currency_code,
                  paid_amount::text AS paid_amount,
                  refunded_amount::text AS refunded_amount,
                  net_revenue_amount::text AS net_revenue_amount,
                  order_count,
                  order_status_counts
           FROM reporting.kpi_projections
           WHERE dimension_type = 'SHOP' AND dimension_value = $1
           ORDER BY date_window DESC
           LIMIT $2`,
          [params.sellerId, rowLimit],
        );
        rowCount = rows.length;
        csvContent = this.generateSellerOrdersCsv(rows);
      } else {
        const rows = await this.db.query(
          `SELECT * FROM reporting.processed_events ORDER BY occurred_at DESC LIMIT $1`,
          [rowLimit],
        );
        rowCount = rows.length;
        csvContent = this.generateEventsCsv(rows);
      }

      // 1. Generate storageRef and save artifact
      const storageRef = `exports/${new Date().toISOString().slice(0, 10)}/export-${id}.${job.file_format.toLowerCase()}`;
      this.artifactStorage.set(storageRef, csvContent);

      // 2. Generate cryptographically signed expiring download token
      const downloadToken = randomBytes(24).toString('hex');
      const expiresAt = new Date(Date.now() + SIGNED_URL_TTL_MS);
      const fileUrl = `/reports/exports/${id}/download?token=${downloadToken}`;

      // 3. Update job as COMPLETED
      const updated = (await this.db.query(
        `UPDATE reporting.report_export_jobs
         SET status = 'COMPLETED',
             storage_ref = $1,
             download_token = $2,
             expires_at = $3,
             file_url = $4,
             row_count = $5,
             completed_at = NOW()
         WHERE id = $6
         RETURNING *`,
        [
          storageRef,
          downloadToken,
          expiresAt.toISOString(),
          fileUrl,
          rowCount,
          id,
        ],
      )) as ReportExportJobRow[];

      return updated[0];
    } catch (error: any) {
      this.logger.error(`Export job ${id} failed: ${error.message}`);

      const currentRetries = Number(job.retry_count ?? 0);
      const maxRetries = Number(job.max_retries ?? 3);

      if (currentRetries + 1 < maxRetries) {
        // Retry job
        await this.db.query(
          `UPDATE reporting.report_export_jobs
           SET retry_count = retry_count + 1, status = 'PENDING'
           WHERE id = $1`,
          [id],
        );
        return this.processExportJob(id);
      } else {
        // Terminal failure
        const failed = (await this.db.query(
          `UPDATE reporting.report_export_jobs
           SET status = 'FAILED',
               error_message = $1,
               completed_at = NOW()
           WHERE id = $2
           RETURNING *`,
          [error.message || 'Unknown export error', id],
        )) as ReportExportJobRow[];

        return failed[0];
      }
    }
  }

  /**
   * Verify signed URL token, check expiry, log audit event, and return CSV artifact.
   */
  async getExportArtifact(
    id: string,
    token: string | undefined,
    user?: { id?: string; email?: string },
  ): Promise<{ filename: string; content: string; mimeType: string }> {
    const job = await this.getExportJobById(id);
    if (user?.id && job.requested_by !== user.id) {
      throw new NotFoundException({
        code: 'EXPORT_JOB_NOT_FOUND',
        message: 'Export job was not found.',
      });
    }

    if (job.status !== 'COMPLETED') {
      throw new BadRequestException('Report export job is not completed yet.');
    }

    // 1. Verify signed token
    if (!token || token !== job.download_token) {
      throw new ForbiddenException({
        code: 'INVALID_DOWNLOAD_TOKEN',
        message: 'Invalid or missing signed download token.',
      });
    }

    // 2. Check token expiration
    if (job.expires_at && new Date() > new Date(job.expires_at)) {
      throw new ForbiddenException({
        code: 'DOWNLOAD_LINK_EXPIRED',
        message:
          'The signed download URL has expired. Please request a new export.',
      });
    }

    const content = this.artifactStorage.get(job.storage_ref || '');
    if (content === undefined) {
      throw new NotFoundException({
        code: 'EXPORT_ARTIFACT_NOT_AVAILABLE',
        message: 'The generated export file is no longer available.',
      });
    }

    // 3. Record Audit: EXPORT_DOWNLOADED (NO raw CSV logged)
    const actorId = user?.id || job.requested_by || 'system';
    const actorEmail = user?.email || undefined;
    const auditId = randomUUID();

    await this.db.query(
      `INSERT INTO reporting.report_export_audits (
         id, export_job_id, actor_id, actor_email, action,
         report_type, filters, row_count, file_format, created_at
       )
       VALUES ($1, $2, $3, $4, 'EXPORT_DOWNLOADED', $5, $6::jsonb, $7, $8, NOW())`,
      [
        auditId,
        id,
        actorId,
        actorEmail,
        job.job_type,
        JSON.stringify(this.sanitizeAuditFilters(job.parameters)),
        job.row_count,
        job.file_format,
      ],
    );

    return {
      filename: `report-${id}.${job.file_format.toLowerCase()}`,
      content,
      mimeType: job.file_format === 'CSV' ? 'text/csv' : 'application/json',
    };
  }

  /**
   * Helper to generate CSV for Daily KPIs.
   */
  private generateDailyKpiCsv(rows: any[]): string {
    const header =
      'Date,Timezone,DimensionType,DimensionValue,GMV,PaidAmount,RefundedAmount,NetRevenue,OrderCount,PaymentSuccessCount,PaymentFailedCount,RefundCount,NewUsers,ActiveUsers,ActiveProducts,Auctions,Bids,Deliveries\n';
    const lines = rows.map((r) =>
      [
        r.metric_date,
        r.timezone,
        r.dimension_type,
        r.dimension_value,
        r.gmv_amount,
        r.paid_amount,
        r.refunded_amount,
        r.net_revenue_amount,
        r.order_count,
        r.successful_payment_count,
        r.failed_payment_count,
        r.refund_count,
        r.new_users_count,
        r.active_users_count,
        r.active_products_count,
        r.auction_count,
        r.bid_count,
        r.delivery_count,
      ].join(','),
    );
    return header + lines.join('\n');
  }

  /**
   * Helper to generate CSV for events with PII masked.
   */
  private generateEventsCsv(rows: any[]): string {
    const header =
      'EventId,EventType,AggregateId,OccurredAt,BuyerUserId,CustomerEmail\n';
    const lines = rows.map((r) => {
      const p = r.payload ?? {};
      const maskedUser = this.maskUserId(
        String(p.buyerUserId || p.userId || ''),
      );
      const maskedEmail = this.maskEmail(String(p.email || ''));
      return [
        r.event_id,
        r.event_type,
        r.aggregate_id,
        r.occurred_at,
        maskedUser,
        maskedEmail,
      ].join(',');
    });
    return header + lines.join('\n');
  }

  private generateSellerOrdersCsv(rows: any[]): string {
    const header =
      'Date,Currency,PaidAmount,RefundedAmount,NetRevenue,OrderCount,OrderStatusCounts\n';
    const lines = rows.map((row) =>
      [
        row.report_date,
        row.currency_code,
        row.paid_amount,
        row.refunded_amount,
        row.net_revenue_amount,
        row.order_count,
        JSON.stringify(row.order_status_counts ?? {}),
      ]
        .map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`)
        .join(','),
    );
    return header + lines.join('\n');
  }

  private maskUserId(userId: string): string {
    if (!userId) return '';
    if (userId.length <= 6) return 'usr-***';
    return `${userId.slice(0, 4)}***${userId.slice(-3)}`;
  }

  private maskEmail(email: string): string {
    if (!email || !email.includes('@')) return '***@***.***';
    const [name, domain] = email.split('@');
    const maskedName =
      name.length > 2 ? `${name[0]}***${name.slice(-1)}` : `${name[0]}***`;
    return `${maskedName}@${domain}`;
  }

  private sanitizeAuditFilters(filters: any): any {
    if (!filters || typeof filters !== 'object') return {};
    const { password, secret, token, ...sanitized } = filters;
    return sanitized;
  }
}
