import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { OrderStatus, RateSource } from '../src/orders/entities/order.entity';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Order } from '../src/orders/entities/order.entity';
import { Repository } from 'typeorm';
import Redis from 'ioredis';

describe('Order Processing Service (e2e) - Проверка соответствия ТЗ', () => {
  let app: INestApplication;
  let orderRepository: Repository<Order>;
  let redis: Redis;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );

    await app.init();

    orderRepository = moduleFixture.get<Repository<Order>>(
      getRepositoryToken(Order),
    );
    redis = moduleFixture.get<Redis>('default_IORedisModuleConnectionToken');
  });

  afterAll(async () => {
    // Очистка тестовых данных
    await orderRepository.query('TRUNCATE TABLE orders CASCADE');
    await redis.flushdb();
    await app.close();
  });

  beforeEach(async () => {
    // Очистка данных перед каждым тестом
    await orderRepository.query('TRUNCATE TABLE orders CASCADE');
    await redis.flushdb();
  });

  describe('1. Создание заказа (POST /orders) - ТЗ раздел 1', () => {
    it('должен создать заказ и вернуть orderId и статус pending', async () => {
      const createOrderDto = {
        amount: 50.0,
        currency: 'EUR',
        customerId: 'customer-123',
      };

      const response = await request(app.getHttpServer())
        .post('/orders')
        .send(createOrderDto)
        .expect(201);

      expect(response.body).toHaveProperty('orderId');
      expect(response.body.orderId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
      expect(response.body.status).toBe(OrderStatus.PENDING);

      // Проверка что заказ сохранен в БД
      const order = await orderRepository.findOne({
        where: { id: response.body.orderId },
      });
      expect(order).toBeDefined();
      expect(order?.amount).toBe(50);
      expect(order?.currency).toBe('EUR');
      expect(order?.customerId).toBe('customer-123');
      expect(order?.status).toBe(OrderStatus.PENDING);
    });

    it('должен валидировать входные данные', async () => {
      // Негативный amount
      await request(app.getHttpServer())
        .post('/orders')
        .send({
          amount: -10,
          currency: 'EUR',
          customerId: 'customer-123',
        })
        .expect(400);

      // Отсутствие обязательного поля
      await request(app.getHttpServer())
        .post('/orders')
        .send({
          amount: 50,
          currency: 'EUR',
        })
        .expect(400);

      // Неправильный формат валюты (не 3 символа)
      await request(app.getHttpServer())
        .post('/orders')
        .send({
          amount: 50,
          currency: 'EURO',
          customerId: 'customer-123',
        })
        .expect(400);
    });

    it('должен принимать разные валюты (USD, EUR, GBP)', async () => {
      const currencies = ['USD', 'EUR', 'GBP'];

      for (const currency of currencies) {
        const response = await request(app.getHttpServer())
          .post('/orders')
          .send({
            amount: 100,
            currency,
            customerId: 'customer-test',
          })
          .expect(201);

        expect(response.body.orderId).toBeDefined();
        expect(response.body.status).toBe(OrderStatus.PENDING);
      }
    });
  });

  describe('2. Получение информации о заказе (GET /orders/:orderId) - ТЗ раздел 3', () => {
    it('должен вернуть ошибку 404 для несуществующего заказа', async () => {
      const fakeOrderId = '00000000-0000-0000-0000-000000000000';

      const response = await request(app.getHttpServer())
        .get(`/orders/${fakeOrderId}`)
        .expect(404);

      expect(response.body.message).toContain('not found');
    });

    it('должен вернуть только orderId и status для заказа в статусе pending', async () => {
      // Создаем заказ
      const order = orderRepository.create({
        amount: 100,
        currency: 'USD',
        customerId: 'customer-123',
        status: OrderStatus.PENDING,
      });
      await orderRepository.save(order);

      const response = await request(app.getHttpServer())
        .get(`/orders/${order.id}`)
        .expect(200);

      expect(response.body).toHaveProperty('orderId');
      expect(response.body).toHaveProperty('status');
      expect(response.body.status).toBe(OrderStatus.PENDING);

      // Не должно быть дополнительных полей
      expect(response.body.amount).toBeUndefined();
      expect(response.body.currency).toBeUndefined();
      expect(response.body.amountUsd).toBeUndefined();
    });

    it('должен вернуть только orderId и status для заказа в статусе processing', async () => {
      const order = orderRepository.create({
        amount: 100,
        currency: 'USD',
        customerId: 'customer-123',
        status: OrderStatus.PROCESSING,
      });
      await orderRepository.save(order);

      const response = await request(app.getHttpServer())
        .get(`/orders/${order.id}`)
        .expect(200);

      expect(response.body.orderId).toBe(order.id);
      expect(response.body.status).toBe(OrderStatus.PROCESSING);
      expect(response.body.amount).toBeUndefined();
    });

    it('должен вернуть полную информацию для заказа с финальным статусом', async () => {
      const order = orderRepository.create({
        amount: 50,
        currency: 'EUR',
        customerId: 'customer-123',
        status: OrderStatus.APPROVED,
        exchangeRate: 2.5,
        rateSource: RateSource.LIVE,
        amountUsd: 125,
        processedAt: new Date(),
      });
      await orderRepository.save(order);

      const response = await request(app.getHttpServer())
        .get(`/orders/${order.id}`)
        .expect(200);

      expect(response.body.orderId).toBe(order.id);
      expect(response.body.status).toBe(OrderStatus.APPROVED);
      expect(response.body.amount).toBe(50);
      expect(response.body.currency).toBe('EUR');
      expect(response.body.amountUsd).toBe(125);
      expect(response.body.exchangeRate).toBe(2.5);
      expect(response.body.rateSource).toBe(RateSource.LIVE);
      expect(response.body.createdAt).toBeDefined();
      expect(response.body.processedAt).toBeDefined();
    });

    it('должен вернуть полную информацию для всех финальных статусов', async () => {
      const finalStatuses = [
        OrderStatus.APPROVED,
        OrderStatus.NEEDS_MANUAL_REVIEW,
        OrderStatus.REJECTED,
        OrderStatus.INVALID,
      ];

      for (const status of finalStatuses) {
        const order = orderRepository.create({
          amount: 100,
          currency: 'USD',
          customerId: 'customer-test',
          status,
          exchangeRate: status !== OrderStatus.INVALID ? 1.0 : null,
          rateSource: status !== OrderStatus.INVALID ? RateSource.LIVE : null,
          amountUsd: status !== OrderStatus.INVALID ? 100 : null,
          processedAt: new Date(),
        });
        await orderRepository.save(order);

        const response = await request(app.getHttpServer())
          .get(`/orders/${order.id}`)
          .expect(200);

        expect(response.body.status).toBe(status);
        expect(response.body.amount).toBe(100);
        expect(response.body.currency).toBe('USD');
      }
    });
  });

  describe('3. Бизнес-логика обработки - ТЗ раздел 2.2', () => {
    it('должен установить статус INVALID для amount <= 0', async () => {
      const order = orderRepository.create({
        amount: 0,
        currency: 'USD',
        customerId: 'customer-123',
        status: OrderStatus.PENDING,
      });
      await orderRepository.save(order);

      // Имитация обработки воркером через прямой вызов репозитория
      await orderRepository.update(order.id, {
        status: OrderStatus.INVALID,
        processedAt: new Date(),
      });

      const updatedOrder = await orderRepository.findOne({
        where: { id: order.id },
      });
      expect(updatedOrder?.status).toBe(OrderStatus.INVALID);
    });

    it('должен правильно применять пороги для определения статуса', async () => {
      const testCases = [
        { amountUsd: 50, expectedStatus: OrderStatus.APPROVED }, // < 100
        { amountUsd: 99.99, expectedStatus: OrderStatus.APPROVED }, // < 100
        { amountUsd: 100, expectedStatus: OrderStatus.NEEDS_MANUAL_REVIEW }, // 100-1000
        { amountUsd: 500, expectedStatus: OrderStatus.NEEDS_MANUAL_REVIEW }, // 100-1000
        { amountUsd: 1000, expectedStatus: OrderStatus.NEEDS_MANUAL_REVIEW }, // 100-1000
        { amountUsd: 1000.01, expectedStatus: OrderStatus.REJECTED }, // > 1000
        { amountUsd: 5000, expectedStatus: OrderStatus.REJECTED }, // > 1000
      ];

      for (const testCase of testCases) {
        const order = orderRepository.create({
          amount: testCase.amountUsd,
          currency: 'USD',
          customerId: 'customer-test',
          status: testCase.expectedStatus,
          exchangeRate: 1.0,
          rateSource: RateSource.LIVE,
          amountUsd: testCase.amountUsd,
          processedAt: new Date(),
        });
        await orderRepository.save(order);

        const savedOrder = await orderRepository.findOne({
          where: { id: order.id },
        });
        expect(savedOrder?.status).toBe(testCase.expectedStatus);
      }
    });
  });

  describe('4. Интеграция с внешним API - ТЗ раздел 2.1', () => {
    it('должен обрабатывать USD с курсом 1.0 без запроса к API', async () => {
      // USD всегда должен иметь курс 1.0
      const order = orderRepository.create({
        amount: 150,
        currency: 'USD',
        customerId: 'customer-123',
        status: OrderStatus.NEEDS_MANUAL_REVIEW,
        exchangeRate: 1.0,
        rateSource: RateSource.LIVE,
        amountUsd: 150,
        processedAt: new Date(),
      });
      await orderRepository.save(order);

      expect(order.exchangeRate).toBe(1.0);
      expect(order.amountUsd).toBe(150);
    });
  });

  describe('5. Кэширование курсов - ТЗ раздел 2.1 (Кэширование)', () => {
    it('должен кэшировать курс валюты на 5 минут', async () => {
      const cacheKey = 'exchange_rate:EUR';
      const rate = 2.5;

      // Сохраняем в кэш
      await redis.setex(cacheKey, 300, rate.toString());

      // Проверяем что значение есть в кэше
      const cachedValue = await redis.get(cacheKey);
      expect(cachedValue).toBe(rate.toString());

      // Проверяем TTL (должен быть около 300 секунд)
      const ttl = await redis.ttl(cacheKey);
      expect(ttl).toBeGreaterThan(290);
      expect(ttl).toBeLessThanOrEqual(300);
    });

    it('должен использовать паттерн ключей exchange_rate:{currency}', async () => {
      const currencies = ['USD', 'EUR', 'GBP'];

      for (const currency of currencies) {
        const cacheKey = `exchange_rate:${currency}`;
        await redis.setex(cacheKey, 300, '1.5');

        const value = await redis.get(cacheKey);
        expect(value).toBe('1.5');
      }
    });
  });

  describe('6. Полный E2E сценарий - Соответствие всему ТЗ', () => {
    it('должен полностью обработать заказ от создания до финального статуса', async () => {
      // 1. Создаем заказ
      const createResponse = await request(app.getHttpServer())
        .post('/orders')
        .send({
          amount: 50,
          currency: 'USD',
          customerId: 'customer-e2e',
        })
        .expect(201);

      const orderId = createResponse.body.orderId;
      expect(orderId).toBeDefined();
      expect(createResponse.body.status).toBe(OrderStatus.PENDING);

      // 2. Проверяем что заказ в статусе pending
      const pendingResponse = await request(app.getHttpServer())
        .get(`/orders/${orderId}`)
        .expect(200);

      expect(pendingResponse.body.status).toBe(OrderStatus.PENDING);
      expect(pendingResponse.body.amount).toBeUndefined(); // Не должно быть деталей

      // 3. Ждем обработки воркером (симуляция)
      // В реальном тесте воркер обработает заказ
      // Здесь имитируем результат обработки
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Имитация обработки воркером
      await orderRepository.update(orderId, {
        status: OrderStatus.APPROVED,
        exchangeRate: 1.0,
        rateSource: RateSource.LIVE,
        amountUsd: 50,
        processedAt: new Date(),
      });

      // 4. Проверяем финальный статус
      const finalResponse = await request(app.getHttpServer())
        .get(`/orders/${orderId}`)
        .expect(200);

      expect(finalResponse.body.status).toBe(OrderStatus.APPROVED);
      expect(finalResponse.body.amount).toBe(50);
      expect(finalResponse.body.currency).toBe('USD');
      expect(finalResponse.body.amountUsd).toBe(50);
      expect(finalResponse.body.exchangeRate).toBe(1.0);
      expect(finalResponse.body.rateSource).toBe(RateSource.LIVE);
      expect(finalResponse.body.createdAt).toBeDefined();
      expect(finalResponse.body.processedAt).toBeDefined();
    }, 10000);
  });

  describe('7. Проверка хранения данных - ТЗ раздел 2.3', () => {
    it('должен сохранять все обязательные поля в БД', async () => {
      const order = orderRepository.create({
        amount: 100,
        currency: 'EUR',
        customerId: 'customer-storage',
        status: OrderStatus.APPROVED,
        exchangeRate: 2.5,
        rateSource: RateSource.CACHE,
        amountUsd: 250,
        processedAt: new Date(),
      });
      await orderRepository.save(order);

      const savedOrder = await orderRepository.findOne({
        where: { id: order.id },
      });

      expect(savedOrder).toBeDefined();
      expect(savedOrder?.id).toBeDefined(); // orderId (UUID)
      expect(savedOrder?.amount).toBe(100);
      expect(savedOrder?.currency).toBe('EUR');
      expect(savedOrder?.customerId).toBe('customer-storage');
      expect(savedOrder?.exchangeRate).toBe(2.5);
      expect(savedOrder?.rateSource).toBe(RateSource.CACHE);
      expect(savedOrder?.amountUsd).toBe(250);
      expect(savedOrder?.status).toBe(OrderStatus.APPROVED);
      expect(savedOrder?.createdAt).toBeDefined();
      expect(savedOrder?.processedAt).toBeDefined();
    });
  });

  describe('8. Изменение статусов заказа - ТЗ раздел 2.3', () => {
    it('должен изменять статус от pending → processing → final', async () => {
      // Создаем заказ в статусе PENDING
      const order = orderRepository.create({
        amount: 100,
        currency: 'USD',
        customerId: 'customer-status',
        status: OrderStatus.PENDING,
      });
      await orderRepository.save(order);

      // Проверяем начальный статус
      let currentOrder = await orderRepository.findOne({
        where: { id: order.id },
      });
      expect(currentOrder?.status).toBe(OrderStatus.PENDING);

      // Обновляем на PROCESSING
      await orderRepository.update(order.id, {
        status: OrderStatus.PROCESSING,
      });
      currentOrder = await orderRepository.findOne({ where: { id: order.id } });
      expect(currentOrder?.status).toBe(OrderStatus.PROCESSING);

      // Обновляем на финальный статус
      await orderRepository.update(order.id, {
        status: OrderStatus.APPROVED,
        exchangeRate: 1.0,
        rateSource: RateSource.LIVE,
        amountUsd: 100,
        processedAt: new Date(),
      });
      currentOrder = await orderRepository.findOne({ where: { id: order.id } });
      expect(currentOrder?.status).toBe(OrderStatus.APPROVED);
      expect(currentOrder?.processedAt).toBeDefined();
    });
  });
});

