import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ReportExportJobRow,
  ReportExportService,
} from './report-export.service.js';

describe('ReportExportService (NEX-REP-04)', () => {
  let exportService: ReportExportService;
  let jobs: Map<string, ReportExportJobRow>;
  let audits: any[];
  let queryCount: number;
  let mockDb: DataSource;
  let queries: Array<{ sql: string; params: any[] }>;

  beforeEach(() => {
    jobs = new Map<string, ReportExportJobRow>();
    audits = [];
    queryCount = 0;
    queries = [];

    mockDb = {
      query: async (sql: string, params: any[] = []): Promise<any[]> => {
        queryCount += 1;
        queries.push({ sql, params });

        // Insert job
        if (sql.includes('INSERT INTO reporting.report_export_jobs')) {
          const [id, jobType, reqBy, parameters, format] = params;
          const row: ReportExportJobRow = {
            id,
            job_type: jobType,
            requested_by: reqBy,
            parameters: JSON.parse(parameters),
            status: 'PENDING',
            storage_ref: null,
            download_token: null,
            expires_at: null,
            file_url: null,
            file_format: format,
            row_count: 0,
            retry_count: 0,
            max_retries: 3,
            error_message: null,
            created_at: new Date().toISOString(),
            started_at: null,
            completed_at: null,
          };
          jobs.set(id, row);
          return [row];
        }

        // Insert audit
        if (sql.includes('INSERT INTO reporting.report_export_audits')) {
          const isRequested = sql.includes('EXPORT_REQUESTED');
          const audit = isRequested
            ? {
                id: params[0],
                exportJobId: params[1],
                actorId: params[2],
                actorEmail: params[3],
                action: 'EXPORT_REQUESTED',
                reportType: params[4],
                filters: JSON.parse(params[5]),
                rowCount: 0,
                format: params[6],
                createdAt: new Date().toISOString(),
              }
            : {
                id: params[0],
                exportJobId: params[1],
                actorId: params[2],
                actorEmail: params[3],
                action: 'EXPORT_DOWNLOADED',
                reportType: params[4],
                filters: JSON.parse(params[5]),
                rowCount: params[6],
                format: params[7],
                createdAt: new Date().toISOString(),
              };
          audits.push(audit);
          return [audit];
        }

        // Select job by ID
        if (sql.includes('WHERE id = $1 AND requested_by = $2')) {
          const row = jobs.get(params[0]);
          return row && row.requested_by === params[1] ? [{ ...row }] : [];
        }

        if (
          sql.includes(
            'SELECT * FROM reporting.report_export_jobs WHERE id = $1',
          )
        ) {
          const id = params[0];
          const row = jobs.get(id);
          return row ? [{ ...row }] : [];
        }

        // Processing update
        if (sql.includes("SET status = 'PROCESSING'")) {
          const id = params[0];
          const row = jobs.get(id);
          if (row) {
            row.status = 'PROCESSING';
            row.started_at = new Date().toISOString();
          }
          return [];
        }

        // Completed update
        if (sql.includes("SET status = 'COMPLETED'")) {
          const [storageRef, token, expiresAt, fileUrl, rowCount, id] = params;
          const row = jobs.get(id);
          if (row) {
            row.status = 'COMPLETED';
            row.storage_ref = storageRef;
            row.download_token = token;
            row.expires_at = expiresAt;
            row.file_url = fileUrl;
            row.row_count = rowCount;
            row.completed_at = new Date().toISOString();
            return [{ ...row }];
          }
          return [];
        }

        // Retry update
        if (sql.includes('SET retry_count = retry_count + 1')) {
          const id = params[0];
          const row = jobs.get(id);
          if (row) {
            row.retry_count = Number(row.retry_count) + 1;
            row.status = 'PENDING';
          }
          return [];
        }

        // Failed update
        if (sql.includes("SET status = 'FAILED'")) {
          const [errMsg, id] = params;
          const row = jobs.get(id);
          if (row) {
            row.status = 'FAILED';
            row.error_message = errMsg;
            row.completed_at = new Date().toISOString();
            return [{ ...row }];
          }
          return [];
        }

        // Daily metrics rows
        if (sql.includes('FROM reporting.daily_metrics')) {
          return [
            {
              metric_date: '2026-10-22',
              timezone: 'Asia/Ho_Chi_Minh',
              dimension_type: 'OVERALL',
              dimension_value: 'ALL',
              gmv_amount: '1200000',
              paid_amount: '1200000',
              refunded_amount: '0',
              net_revenue_amount: '1200000',
              order_count: 1,
              successful_payment_count: 1,
              failed_payment_count: 0,
              refund_count: 0,
              new_users_count: 1,
              active_users_count: 1,
              active_products_count: 1,
              auction_count: 0,
              bid_count: 0,
              delivery_count: 1,
            },
          ];
        }

        if (sql.includes('FROM reporting.kpi_projections')) {
          return [
            {
              report_date: '2026-11-22',
              currency_code: 'VND',
              paid_amount: '125000',
              refunded_amount: '0',
              net_revenue_amount: '125000',
              order_count: 1,
              order_status_counts: { PAID: 1 },
            },
          ];
        }

        // Events rows
        if (sql.includes('FROM reporting.processed_events')) {
          return [
            {
              event_id: 'evt-101',
              event_type: 'commerce.order.created',
              aggregate_id: 'ord-101',
              occurred_at: '2026-10-22T09:00:00.000Z',
              payload: {
                buyerUserId: 'usr-buyer-001',
                email: 'buyer.vip@nexus.local',
                totalAmount: '1200000',
              },
            },
          ];
        }

        return [];
      },
    } as unknown as DataSource;

    exportService = new ReportExportService(mockDb);
  });

  describe('Validation: Max Row & Date Range Caps', () => {
    it('rejects export request when rowLimit exceeds 50,000 cap', () => {
      expect(() =>
        exportService.validateExportParameters({
          jobType: 'DAILY_KPI',
          parameters: { rowLimit: 60000 },
        }),
      ).toThrow(BadRequestException);

      try {
        exportService.validateExportParameters({
          jobType: 'DAILY_KPI',
          parameters: { rowLimit: 60000 },
        });
      } catch (err: any) {
        expect(err.response.code).toBe('ROW_LIMIT_EXCEEDED');
      }
    });

    it('rejects export request when date range exceeds 90 days cap', () => {
      expect(() =>
        exportService.validateExportParameters({
          jobType: 'DAILY_KPI',
          parameters: { fromDate: '2026-01-01', toDate: '2026-06-01' },
        }),
      ).toThrow(BadRequestException);

      try {
        exportService.validateExportParameters({
          jobType: 'DAILY_KPI',
          parameters: { fromDate: '2026-01-01', toDate: '2026-06-01' },
        });
      } catch (err: any) {
        expect(err.response.code).toBe('DATE_RANGE_EXCEEDS_CAP');
      }
    });

    it('rejects export request when fromDate is chronologically after toDate', () => {
      expect(() =>
        exportService.validateExportParameters({
          jobType: 'DAILY_KPI',
          parameters: { fromDate: '2026-10-25', toDate: '2026-10-20' },
        }),
      ).toThrow(BadRequestException);

      try {
        exportService.validateExportParameters({
          jobType: 'DAILY_KPI',
          parameters: { fromDate: '2026-10-25', toDate: '2026-10-20' },
        });
      } catch (err: any) {
        expect(err.response.code).toBe('DATE_RANGE_INVALID');
      }
    });
  });

  describe('Job Execution, Signed URLs & Expiry', () => {
    it('scopes seller export status and downloads to the owner', async () => {
      const job = await exportService.createExportJob(
        {
          jobType: 'ORDERS_SUMMARY',
          parameters: { sellerId: 'seller-1' },
        },
        { id: 'seller-1' },
      );
      const completed = await exportService.processExportJob(job.id);
      const status = await exportService.getExportStatus(job.id, 'seller-1');
      const sellerDataQuery = queries.find((query) =>
        query.sql.includes('FROM reporting.kpi_projections'),
      );

      expect(status.status).toBe('COMPLETED');
      expect(sellerDataQuery?.sql).toContain(
        "dimension_type = 'SHOP' AND dimension_value = $1",
      );
      expect(sellerDataQuery?.params).toEqual(['seller-1', 5000]);
      expect(status).not.toHaveProperty('download_token');
      expect(status.file_url).toBe(
        `/reports/exports/${job.id}/download?token=${completed.download_token}`,
      );
      expect(audits.some((audit) => audit.action === 'EXPORT_DOWNLOADED')).toBe(
        false,
      );

      await expect(
        exportService.getExportStatus(job.id, 'another-seller'),
      ).rejects.toThrow('Export job was not found.');
      await expect(
        exportService.getExportArtifact(job.id, completed.download_token!, {
          id: 'another-seller',
        }),
      ).rejects.toThrow('Export job was not found.');

      const restartedService = new ReportExportService(mockDb);
      const auditCount = audits.length;
      await expect(
        restartedService.getExportArtifact(job.id, completed.download_token!, {
          id: 'seller-1',
        }),
      ).rejects.toMatchObject({
        response: { code: 'EXPORT_ARTIFACT_NOT_AVAILABLE' },
      });
      expect(audits).toHaveLength(auditCount);

      const artifact = await exportService.getExportArtifact(
        job.id,
        completed.download_token!,
        { id: 'seller-1' },
      );
      expect(artifact.content).toContain('2026-11-22');
      expect(artifact.content).toContain('"125000"');
      expect(artifact.content).not.toContain('buyer.vip');
    });

    it('creates job, generates signed URL with 15-min expiry, and masks PII in CSV', async () => {
      const job = await exportService.createExportJob(
        {
          jobType: 'ORDERS_SUMMARY',
          fileFormat: 'CSV',
          parameters: { rowLimit: 100 },
        },
        { id: 'usr-admin-1', email: 'admin@nexus.local' },
      );

      // Verify EXPORT_REQUESTED audit was recorded
      expect(audits).toHaveLength(1);
      expect(audits[0].action).toBe('EXPORT_REQUESTED');
      expect(audits[0].actorId).toBe('usr-admin-1');

      // Process export job
      const completed = await exportService.processExportJob(job.id);

      expect(completed.status).toBe('COMPLETED');
      expect(completed.storage_ref).toContain(job.id);
      expect(completed.download_token).toBeDefined();
      expect(completed.expires_at).toBeDefined();
      expect(completed.row_count).toBe(1);

      // Download with valid token
      const artifact = await exportService.getExportArtifact(
        job.id,
        completed.download_token!,
        { id: 'usr-admin-1', email: 'admin@nexus.local' },
      );

      expect(artifact.mimeType).toBe('text/csv');
      // PII masking verification: email buyer.vip@nexus.local -> b***p@nexus.local, usr-buyer-001 -> usr-***001
      expect(artifact.content).toContain('b***p@nexus.local');
      expect(artifact.content).toContain('usr-***001');

      // Verify EXPORT_DOWNLOADED audit was recorded
      expect(audits).toHaveLength(2);
      expect(audits[1].action).toBe('EXPORT_DOWNLOADED');
      // Verify NO raw CSV was logged in audits
      expect(audits[1].filters.rawCsv).toBeUndefined();
    });

    it('rejects download when signed token is wrong or missing', async () => {
      const job = await exportService.createExportJob({ jobType: 'DAILY_KPI' });
      await exportService.processExportJob(job.id);

      await expect(
        exportService.getExportArtifact(job.id, 'wrong-token-abc'),
      ).rejects.toThrow(ForbiddenException);

      try {
        await exportService.getExportArtifact(job.id, 'wrong-token-abc');
      } catch (err: any) {
        expect(err.response.code).toBe('INVALID_DOWNLOAD_TOKEN');
      }
    });

    it('rejects download when signed URL has expired', async () => {
      const job = await exportService.createExportJob({ jobType: 'DAILY_KPI' });
      const completed = await exportService.processExportJob(job.id);

      // Manually simulate expired timestamp (1 hour ago)
      const stored = jobs.get(job.id);
      if (stored) {
        stored.expires_at = new Date(Date.now() - 3600 * 1000).toISOString();
      }

      await expect(
        exportService.getExportArtifact(job.id, completed.download_token!),
      ).rejects.toThrow(ForbiddenException);

      try {
        await exportService.getExportArtifact(
          job.id,
          completed.download_token!,
        );
      } catch (err: any) {
        expect(err.response.code).toBe('DOWNLOAD_LINK_EXPIRED');
      }
    });
  });

  describe('Job Retries and Terminal Failure', () => {
    it('retries on failure and marks as FAILED once max_retries is reached', async () => {
      const job = await exportService.createExportJob({ jobType: 'DAILY_KPI' });

      // Mock failure by throwing inside query
      const failDb = {
        query: async (sql: string, params: any[] = []): Promise<any[]> => {
          if (
            sql.includes(
              'SELECT * FROM reporting.report_export_jobs WHERE id = $1',
            )
          ) {
            const row = jobs.get(job.id);
            return row ? [{ ...row }] : [];
          }
          if (sql.includes("SET status = 'PROCESSING'")) return [];
          if (sql.includes('SET retry_count = retry_count + 1')) {
            const row = jobs.get(job.id);
            if (row) {
              row.retry_count += 1;
              row.status = 'PENDING';
            }
            return [];
          }
          if (sql.includes("SET status = 'FAILED'")) {
            const [errMsg] = params;
            const row = jobs.get(job.id);
            if (row) {
              row.status = 'FAILED';
              row.error_message = errMsg;
            }
            return [{ ...row }];
          }
          if (sql.includes('FROM reporting.daily_metrics')) {
            throw new Error('Database disk full simulation');
          }
          return [];
        },
      } as unknown as DataSource;

      const failingService = new ReportExportService(failDb);

      // Set retries already at 2 (so next failure hits max_retries = 3)
      const stored = jobs.get(job.id);
      if (stored) stored.retry_count = 2;

      const failedJob = await failingService.processExportJob(job.id);

      expect(failedJob.status).toBe('FAILED');
      expect(failedJob.error_message).toContain(
        'Database disk full simulation',
      );
    });
  });
});
