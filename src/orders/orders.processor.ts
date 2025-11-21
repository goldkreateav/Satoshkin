import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { OrdersService } from './orders.service';
import { CurrencyService } from '../currency/currency.service';
import { OrderStatus, RateSource } from './entities/order.entity';

@Processor('orders')
export class OrdersProcessor extends WorkerHost {
  private readonly logger = new Logger(OrdersProcessor.name);

  constructor(
    private readonly ordersService: OrdersService,
    private readonly currencyService: CurrencyService,
  ) {
    super();
  }

  async process(job: Job<{ orderId: string }>): Promise<void> {
    const { orderId } = job.data;
    this.logger.log(`Processing order ${orderId}`);

    try {
      // Update status to PROCESSING
      await this.ordersService.updateOrderProcessing(orderId);

      // Load order from database
      const order = await this.ordersService.findById(orderId);
      if (!order) {
        this.logger.error(`Order ${orderId} not found in database`);
        return;
      }

      // Validate amount
      if (order.amount <= 0) {
        this.logger.warn(`Order ${orderId} has invalid amount: ${order.amount}`);
        await this.ordersService.updateOrderResult(
          orderId,
          OrderStatus.INVALID,
          null,
          null,
          null,
        );
        return;
      }

      // Get exchange rate
      let exchangeRate: number;
      let rateSource: RateSource;

      try {
        const rateResult = await this.currencyService.getExchangeRateWithCache(
          order.currency,
        );
        exchangeRate = rateResult.rate;
        rateSource = rateResult.source;
        this.logger.log(
          `Exchange rate for ${order.currency}: ${exchangeRate} (source: ${rateSource})`,
        );
      } catch (error) {
        this.logger.error(
          `Failed to get exchange rate for ${order.currency}: ${
            error instanceof Error ? error.message : 'Unknown error'
          }`,
        );
        await this.ordersService.updateOrderResult(
          orderId,
          OrderStatus.INVALID,
          null,
          null,
          null,
        );
        return;
      }

      // Calculate amount in USD
      const amountUsd = order.amount * exchangeRate;
      this.logger.log(`Order ${orderId} amount in USD: ${amountUsd}`);

      // Apply business rules
      let finalStatus: OrderStatus;

      if (amountUsd < 100) {
        finalStatus = OrderStatus.APPROVED;
      } else if (amountUsd <= 1000) {
        finalStatus = OrderStatus.NEEDS_MANUAL_REVIEW;
      } else {
        finalStatus = OrderStatus.REJECTED;
      }

      this.logger.log(`Order ${orderId} final status: ${finalStatus}`);

      // Update order with results
      await this.ordersService.updateOrderResult(
        orderId,
        finalStatus,
        exchangeRate,
        rateSource,
        amountUsd,
      );

      this.logger.log(`Order ${orderId} processing completed successfully`);
    } catch (error) {
      this.logger.error(
        `Error processing order ${orderId}: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
        error instanceof Error ? error.stack : undefined,
      );
      throw error; // Re-throw to let BullMQ handle retry logic
    }
  }
}

