import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CartIdentityGuard } from '../cart/cart-identity.guard.js';
import type { CartRequest } from '../cart/cart-identity.guard.js';
import { InvoicesService } from './invoices.service.js';

@Controller()
@UseGuards(CartIdentityGuard)
@ApiTags('Invoices')
export class InvoicesController {
  constructor(private readonly invoicesService: InvoicesService) {}

  @Post('orders/:orderId/invoices')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Generate an invoice for a paid order (idempotent)',
    description:
      'Creates and starts async rendering for an eligible paid order invoice. Returns existing invoice if already requested.',
  })
  @ApiParam({ name: 'orderId', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 201, description: 'Invoice requested or retrieved.' })
  @ApiResponse({ status: 400, description: 'Order not paid or not eligible.' })
  @ApiResponse({
    status: 403,
    description: 'Forbidden: not an order participant.',
  })
  async generateInvoice(
    @Req() request: CartRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in before requesting an invoice.',
      });
    }
    return this.invoicesService.generateInvoice(
      request.user.id,
      orderId,
      request.user.permissions ?? [],
    );
  }

  @Get('orders/:orderId/invoices')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Get invoice by order ID',
    description:
      'Retrieves the invoice for an order. Returns a time-limited signed download link only when the document is ready (status: GENERATED).',
  })
  @ApiParam({ name: 'orderId', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'Invoice retrieved.' })
  @ApiResponse({
    status: 403,
    description: 'Forbidden: not an order participant.',
  })
  @ApiResponse({ status: 404, description: 'Invoice not found.' })
  async getInvoiceByOrder(
    @Req() request: CartRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in to access invoices.',
      });
    }
    return this.invoicesService.getInvoiceByOrder(
      request.user.id,
      orderId,
      request.user.permissions ?? [],
    );
  }

  @Get('invoices/:id')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Get invoice details by invoice ID',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'Invoice retrieved.' })
  @ApiResponse({
    status: 403,
    description: 'Forbidden: not an order participant.',
  })
  @ApiResponse({ status: 404, description: 'Invoice not found.' })
  async getInvoiceById(
    @Req() request: CartRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in to access invoices.',
      });
    }
    return this.invoicesService.getInvoiceById(
      request.user.id,
      id,
      request.user.permissions ?? [],
    );
  }

  @Post('invoices/:id/retry')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Retry rendering a failed invoice',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'Retry initiated.' })
  async retryInvoice(
    @Req() request: CartRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in to retry invoice rendering.',
      });
    }
    return this.invoicesService.retryInvoice(
      request.user.id,
      id,
      request.user.permissions ?? [],
    );
  }

  @Get('invoices/:id/download')
  @ApiOperation({
    summary:
      'Download invoice document via time-limited signed URL or Bearer auth',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiQuery({ name: 'expires', required: false, type: 'string' })
  @ApiQuery({ name: 'signature', required: false, type: 'string' })
  @ApiResponse({ status: 200, description: 'File downloaded.' })
  @ApiResponse({ status: 401, description: 'Expired or invalid signed link.' })
  @ApiResponse({
    status: 404,
    description: 'Document not found or not ready yet.',
  })
  async downloadInvoice(
    @Req() request: CartRequest,
    @Res() response: Response,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('expires') expires?: string,
    @Query('signature') signature?: string,
  ) {
    const file = await this.invoicesService.downloadInvoice(
      id,
      { expires, signature },
      request.user,
    );
    response.setHeader('Content-Type', file.contentType);
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.filename}"`,
    );
    response.send(file.buffer);
  }
}
