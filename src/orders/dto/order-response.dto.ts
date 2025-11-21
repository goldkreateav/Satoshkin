import { OrderStatus, RateSource } from '../entities/order.entity';

export class OrderResponseDto {
  orderId: string;
  status: OrderStatus;
  amount?: number;
  currency?: string;
  amountUsd?: number;
  exchangeRate?: number;
  rateSource?: RateSource;
  createdAt?: Date;
  processedAt?: Date;
}


