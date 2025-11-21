import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { v4 as uuidv4 } from 'uuid';
import { Order, OrderStatus, RateSource } from './entities/order.entity';
import { CreateOrderDto } from './dto/create-order.dto';
import { OrderResponseDto } from './dto/order-response.dto';
import { OrderNotFoundException } from '../common/exceptions/order-not-found.exception';

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
    @InjectQueue('orders')
    private readonly ordersQueue: Queue,
  ) {}

  async createOrder(createOrderDto: CreateOrderDto): Promise<OrderResponseDto> {
    const orderId = uuidv4();

    const order = this.orderRepository.create({
      id: orderId,
      amount: createOrderDto.amount,
      currency: createOrderDto.currency.toUpperCase(),
      customerId: createOrderDto.customerId,
      status: OrderStatus.PENDING,
    });

    await this.orderRepository.save(order);

    this.logger.log(
      `Order created: ${orderId} for customer ${createOrderDto.customerId}, amount: ${createOrderDto.amount} ${createOrderDto.currency}`,
    );

    // Add job to queue
    await this.ordersQueue.add('process-order', { orderId });
    this.logger.log(`Order ${orderId} added to processing queue`);

    return {
      orderId: order.id,
      status: order.status,
    };
  }

  async getOrder(orderId: string): Promise<OrderResponseDto> {
    const order = await this.orderRepository.findOne({ where: { id: orderId } });

    if (!order) {
      throw new OrderNotFoundException(orderId);
    }

    const response: OrderResponseDto = {
      orderId: order.id,
      status: order.status,
    };

    // If order has final status, include all details
    const finalStatuses = [
      OrderStatus.APPROVED,
      OrderStatus.NEEDS_MANUAL_REVIEW,
      OrderStatus.REJECTED,
      OrderStatus.INVALID,
    ];

    if (finalStatuses.includes(order.status)) {
      response.amount = order.amount;
      response.currency = order.currency;
      response.amountUsd = order.amountUsd ?? undefined;
      response.exchangeRate = order.exchangeRate ?? undefined;
      response.rateSource = order.rateSource ?? undefined;
      response.createdAt = order.createdAt;
      response.processedAt = order.processedAt ?? undefined;
    }

    return response;
  }

  async updateOrderProcessing(orderId: string): Promise<void> {
    await this.orderRepository.update(orderId, {
      status: OrderStatus.PROCESSING,
    });
    this.logger.log(`Order ${orderId} status updated to PROCESSING`);
  }

  async updateOrderResult(
    orderId: string,
    status: OrderStatus,
    exchangeRate: number | null,
    rateSource: RateSource | null,
    amountUsd: number | null,
  ): Promise<void> {
    await this.orderRepository.update(orderId, {
      status,
      exchangeRate,
      rateSource,
      amountUsd,
      processedAt: new Date(),
    });
    this.logger.log(`Order ${orderId} processing completed with status: ${status}`);
  }

  async findById(orderId: string): Promise<Order | null> {
    return this.orderRepository.findOne({ where: { id: orderId } });
  }
}


