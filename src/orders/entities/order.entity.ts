import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export enum OrderStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  APPROVED = 'approved',
  NEEDS_MANUAL_REVIEW = 'needs_manual_review',
  REJECTED = 'rejected',
  INVALID = 'invalid',
}

export enum RateSource {
  LIVE = 'live',
  CACHE = 'cache',
}

@Entity('orders')
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('decimal', { precision: 15, scale: 2 })
  amount: number;

  @Column({ length: 3 })
  currency: string;

  @Column({ name: 'customer_id' })
  @Index()
  customerId: string;

  @Column({
    type: 'enum',
    enum: OrderStatus,
    default: OrderStatus.PENDING,
  })
  @Index()
  status: OrderStatus;

  @Column('decimal', { precision: 15, scale: 6, nullable: true, name: 'exchange_rate' })
  exchangeRate: number | null;

  @Column({
    type: 'enum',
    enum: RateSource,
    nullable: true,
    name: 'rate_source',
  })
  rateSource: RateSource | null;

  @Column('decimal', { precision: 15, scale: 2, nullable: true, name: 'amount_usd' })
  amountUsd: number | null;

  @CreateDateColumn({ name: 'created_at' })
  @Index()
  createdAt: Date;

  @Column({ type: 'timestamp', nullable: true, name: 'processed_at' })
  processedAt: Date | null;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}


