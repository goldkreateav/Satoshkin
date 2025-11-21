import { Test, TestingModule } from '@nestjs/testing';
import { OrdersProcessor } from '../src/orders/orders.processor';
import { OrdersService } from '../src/orders/orders.service';
import { CurrencyService } from '../src/currency/currency.service';
import { OrderStatus, RateSource } from '../src/orders/entities/order.entity';
import { Job } from 'bullmq';

describe('OrdersProcessor - Проверка бизнес-логики ТЗ раздел 2.2', () => {
  let processor: OrdersProcessor;
  let ordersService: jest.Mocked<OrdersService>;
  let currencyService: jest.Mocked<CurrencyService>;

  beforeEach(async () => {
    ordersService = {
      updateOrderProcessing: jest.fn(),
      findById: jest.fn(),
      updateOrderResult: jest.fn(),
    } as any;

    currencyService = {
      getExchangeRateWithCache: jest.fn(),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersProcessor,
        {
          provide: OrdersService,
          useValue: ordersService,
        },
        {
          provide: CurrencyService,
          useValue: currencyService,
        },
      ],
    }).compile();

    processor = module.get<OrdersProcessor>(OrdersProcessor);
  });

  describe('Правило 1: amount <= 0 → INVALID - ТЗ требование', () => {
    it('должен установить статус INVALID если amount = 0', async () => {
      const orderId = 'test-order-id';
      const job = { data: { orderId } } as Job<{ orderId: string }>;

      ordersService.findById.mockResolvedValue({
        id: orderId,
        amount: 0,
        currency: 'USD',
        customerId: 'customer-1',
        status: OrderStatus.PENDING,
      } as any);

      await processor.process(job);

      expect(ordersService.updateOrderResult).toHaveBeenCalledWith(
        orderId,
        OrderStatus.INVALID,
        null,
        null,
        null,
      );
    });

    it('должен установить статус INVALID если amount < 0', async () => {
      const orderId = 'test-order-id';
      const job = { data: { orderId } } as Job<{ orderId: string }>;

      ordersService.findById.mockResolvedValue({
        id: orderId,
        amount: -10,
        currency: 'USD',
        customerId: 'customer-1',
        status: OrderStatus.PENDING,
      } as any);

      await processor.process(job);

      expect(ordersService.updateOrderResult).toHaveBeenCalledWith(
        orderId,
        OrderStatus.INVALID,
        null,
        null,
        null,
      );
    });
  });

  describe('Правило 2: Нет курса → INVALID - ТЗ требование', () => {
    it('должен установить статус INVALID при ошибке получения курса', async () => {
      const orderId = 'test-order-id';
      const job = { data: { orderId } } as Job<{ orderId: string }>;

      ordersService.findById.mockResolvedValue({
        id: orderId,
        amount: 100,
        currency: 'XXX',
        customerId: 'customer-1',
        status: OrderStatus.PENDING,
      } as any);

      currencyService.getExchangeRateWithCache.mockRejectedValue(
        new Error('Currency not supported'),
      );

      await processor.process(job);

      expect(ordersService.updateOrderResult).toHaveBeenCalledWith(
        orderId,
        OrderStatus.INVALID,
        null,
        null,
        null,
      );
    });
  });

  describe('Правило 3: amountUsd < 100 → APPROVED - ТЗ требование', () => {
    it('должен установить статус APPROVED если amountUsd < 100', async () => {
      const orderId = 'test-order-id';
      const job = { data: { orderId } } as Job<{ orderId: string }>;

      ordersService.findById.mockResolvedValue({
        id: orderId,
        amount: 50,
        currency: 'USD',
        customerId: 'customer-1',
        status: OrderStatus.PENDING,
      } as any);

      currencyService.getExchangeRateWithCache.mockResolvedValue({
        rate: 1.0,
        source: RateSource.LIVE,
      });

      await processor.process(job);

      expect(ordersService.updateOrderResult).toHaveBeenCalledWith(
        orderId,
        OrderStatus.APPROVED,
        1.0,
        RateSource.LIVE,
        50,
      );
    });

    it('должен установить статус APPROVED если amountUsd = 99.99', async () => {
      const orderId = 'test-order-id';
      const job = { data: { orderId } } as Job<{ orderId: string }>;

      ordersService.findById.mockResolvedValue({
        id: orderId,
        amount: 99.99,
        currency: 'USD',
        customerId: 'customer-1',
        status: OrderStatus.PENDING,
      } as any);

      currencyService.getExchangeRateWithCache.mockResolvedValue({
        rate: 1.0,
        source: RateSource.LIVE,
      });

      await processor.process(job);

      expect(ordersService.updateOrderResult).toHaveBeenCalledWith(
        orderId,
        OrderStatus.APPROVED,
        1.0,
        RateSource.LIVE,
        99.99,
      );
    });
  });

  describe('Правило 4: 100 <= amountUsd <= 1000 → NEEDS_MANUAL_REVIEW - ТЗ требование', () => {
    it('должен установить статус NEEDS_MANUAL_REVIEW если amountUsd = 100', async () => {
      const orderId = 'test-order-id';
      const job = { data: { orderId } } as Job<{ orderId: string }>;

      ordersService.findById.mockResolvedValue({
        id: orderId,
        amount: 100,
        currency: 'USD',
        customerId: 'customer-1',
        status: OrderStatus.PENDING,
      } as any);

      currencyService.getExchangeRateWithCache.mockResolvedValue({
        rate: 1.0,
        source: RateSource.LIVE,
      });

      await processor.process(job);

      expect(ordersService.updateOrderResult).toHaveBeenCalledWith(
        orderId,
        OrderStatus.NEEDS_MANUAL_REVIEW,
        1.0,
        RateSource.LIVE,
        100,
      );
    });

    it('должен установить статус NEEDS_MANUAL_REVIEW если amountUsd = 500', async () => {
      const orderId = 'test-order-id';
      const job = { data: { orderId } } as Job<{ orderId: string }>;

      ordersService.findById.mockResolvedValue({
        id: orderId,
        amount: 500,
        currency: 'USD',
        customerId: 'customer-1',
        status: OrderStatus.PENDING,
      } as any);

      currencyService.getExchangeRateWithCache.mockResolvedValue({
        rate: 1.0,
        source: RateSource.LIVE,
      });

      await processor.process(job);

      expect(ordersService.updateOrderResult).toHaveBeenCalledWith(
        orderId,
        OrderStatus.NEEDS_MANUAL_REVIEW,
        1.0,
        RateSource.LIVE,
        500,
      );
    });

    it('должен установить статус NEEDS_MANUAL_REVIEW если amountUsd = 1000', async () => {
      const orderId = 'test-order-id';
      const job = { data: { orderId } } as Job<{ orderId: string }>;

      ordersService.findById.mockResolvedValue({
        id: orderId,
        amount: 1000,
        currency: 'USD',
        customerId: 'customer-1',
        status: OrderStatus.PENDING,
      } as any);

      currencyService.getExchangeRateWithCache.mockResolvedValue({
        rate: 1.0,
        source: RateSource.LIVE,
      });

      await processor.process(job);

      expect(ordersService.updateOrderResult).toHaveBeenCalledWith(
        orderId,
        OrderStatus.NEEDS_MANUAL_REVIEW,
        1.0,
        RateSource.LIVE,
        1000,
      );
    });
  });

  describe('Правило 5: amountUsd > 1000 → REJECTED - ТЗ требование', () => {
    it('должен установить статус REJECTED если amountUsd > 1000', async () => {
      const orderId = 'test-order-id';
      const job = { data: { orderId } } as Job<{ orderId: string }>;

      ordersService.findById.mockResolvedValue({
        id: orderId,
        amount: 1500,
        currency: 'USD',
        customerId: 'customer-1',
        status: OrderStatus.PENDING,
      } as any);

      currencyService.getExchangeRateWithCache.mockResolvedValue({
        rate: 1.0,
        source: RateSource.LIVE,
      });

      await processor.process(job);

      expect(ordersService.updateOrderResult).toHaveBeenCalledWith(
        orderId,
        OrderStatus.REJECTED,
        1.0,
        RateSource.LIVE,
        1500,
      );
    });

    it('должен установить статус REJECTED если amountUsd = 1000.01', async () => {
      const orderId = 'test-order-id';
      const job = { data: { orderId } } as Job<{ orderId: string }>;

      ordersService.findById.mockResolvedValue({
        id: orderId,
        amount: 1000.01,
        currency: 'USD',
        customerId: 'customer-1',
        status: OrderStatus.PENDING,
      } as any);

      currencyService.getExchangeRateWithCache.mockResolvedValue({
        rate: 1.0,
        source: RateSource.LIVE,
      });

      await processor.process(job);

      expect(ordersService.updateOrderResult).toHaveBeenCalledWith(
        orderId,
        OrderStatus.REJECTED,
        1.0,
        RateSource.LIVE,
        1000.01,
      );
    });
  });

  describe('Вычисление amountUsd - ТЗ требование', () => {
    it('должен правильно вычислять amountUsd = amount * exchangeRate', async () => {
      const orderId = 'test-order-id';
      const job = { data: { orderId } } as Job<{ orderId: string }>;

      ordersService.findById.mockResolvedValue({
        id: orderId,
        amount: 50,
        currency: 'EUR',
        customerId: 'customer-1',
        status: OrderStatus.PENDING,
      } as any);

      currencyService.getExchangeRateWithCache.mockResolvedValue({
        rate: 2.5,
        source: RateSource.LIVE,
      });

      await processor.process(job);

      // 50 * 2.5 = 125 (NEEDS_MANUAL_REVIEW)
      expect(ordersService.updateOrderResult).toHaveBeenCalledWith(
        orderId,
        OrderStatus.NEEDS_MANUAL_REVIEW,
        2.5,
        RateSource.LIVE,
        125,
      );
    });
  });

  describe('Источник курса - ТЗ требование', () => {
    it('должен сохранять source=live при получении курса из API', async () => {
      const orderId = 'test-order-id';
      const job = { data: { orderId } } as Job<{ orderId: string }>;

      ordersService.findById.mockResolvedValue({
        id: orderId,
        amount: 50,
        currency: 'USD',
        customerId: 'customer-1',
        status: OrderStatus.PENDING,
      } as any);

      currencyService.getExchangeRateWithCache.mockResolvedValue({
        rate: 1.0,
        source: RateSource.LIVE,
      });

      await processor.process(job);

      expect(ordersService.updateOrderResult).toHaveBeenCalledWith(
        orderId,
        OrderStatus.APPROVED,
        1.0,
        RateSource.LIVE,
        50,
      );
    });

    it('должен сохранять source=cache при получении курса из кэша', async () => {
      const orderId = 'test-order-id';
      const job = { data: { orderId } } as Job<{ orderId: string }>;

      ordersService.findById.mockResolvedValue({
        id: orderId,
        amount: 50,
        currency: 'EUR',
        customerId: 'customer-1',
        status: OrderStatus.PENDING,
      } as any);

      currencyService.getExchangeRateWithCache.mockResolvedValue({
        rate: 2.5,
        source: RateSource.CACHE,
      });

      await processor.process(job);

      expect(ordersService.updateOrderResult).toHaveBeenCalledWith(
        orderId,
        OrderStatus.NEEDS_MANUAL_REVIEW,
        2.5,
        RateSource.CACHE,
        125,
      );
    });
  });
});

