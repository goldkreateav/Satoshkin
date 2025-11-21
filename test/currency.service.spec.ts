import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { CurrencyService } from '../src/currency/currency.service';
import { CoinGeckoClient } from '../src/currency/coingecko.client';
import { RateSource } from '../src/orders/entities/order.entity';
import { CurrencyNotSupportedException } from '../src/common/exceptions/currency-not-supported.exception';

describe('CurrencyService - Проверка ТЗ раздел 2.1', () => {
  let service: CurrencyService;
  let coinGeckoClient: jest.Mocked<CoinGeckoClient>;
  let redis: any;

  beforeEach(async () => {
    // Мок для Redis
    redis = {
      get: jest.fn(),
      setex: jest.fn(),
    };

    // Мок для CoinGecko Client
    coinGeckoClient = {
      getExchangeRate: jest.fn(),
    } as any;

    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'cache.ttlSeconds') return 300;
        return null;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CurrencyService,
        {
          provide: 'default_IORedisModuleConnectionToken',
          useValue: redis,
        },
        {
          provide: CoinGeckoClient,
          useValue: coinGeckoClient,
        },
        {
          provide: ConfigService,
          useValue: configService,
        },
      ],
    }).compile();

    service = module.get<CurrencyService>(CurrencyService);
  });

  describe('Кэширование курсов - ТЗ требование', () => {
    it('должен использовать кэш если курс актуален (меньше 5 минут)', async () => {
      const currency = 'EUR';
      const cachedRate = 2.5;

      redis.get.mockResolvedValue(cachedRate.toString());

      const result = await service.getExchangeRateWithCache(currency);

      expect(result.rate).toBe(cachedRate);
      expect(result.source).toBe(RateSource.CACHE);
      expect(redis.get).toHaveBeenCalledWith('exchange_rate:EUR');
      expect(coinGeckoClient.getExchangeRate).not.toHaveBeenCalled();
    });

    it('должен запрашивать API при отсутствии кэша', async () => {
      const currency = 'EUR';
      const liveRate = 2.7;

      redis.get.mockResolvedValue(null);
      coinGeckoClient.getExchangeRate.mockResolvedValue(liveRate);

      const result = await service.getExchangeRateWithCache(currency);

      expect(result.rate).toBe(liveRate);
      expect(result.source).toBe(RateSource.LIVE);
      expect(coinGeckoClient.getExchangeRate).toHaveBeenCalledWith('EUR');
      expect(redis.setex).toHaveBeenCalledWith(
        'exchange_rate:EUR',
        300,
        liveRate.toString(),
      );
    });

    it('должен кэшировать курс на 5 минут (300 секунд)', async () => {
      const currency = 'GBP';
      const liveRate = 1.8;

      redis.get.mockResolvedValue(null);
      coinGeckoClient.getExchangeRate.mockResolvedValue(liveRate);

      await service.getExchangeRateWithCache(currency);

      expect(redis.setex).toHaveBeenCalledWith(
        'exchange_rate:GBP',
        300,
        liveRate.toString(),
      );
    });
  });

  describe('Обработка ошибок API - ТЗ требование', () => {
    it('должен использовать устаревший кэш при ошибке API', async () => {
      const currency = 'EUR';
      const staleRate = 2.5;

      // Первый вызов get возвращает null (актуального кэша нет)
      // При ошибке API - повторная проверка возвращает устаревший кэш
      redis.get
        .mockResolvedValueOnce(null) // Первая проверка - нет актуального кэша
        .mockResolvedValueOnce(staleRate.toString()); // Вторая проверка - есть устаревший

      coinGeckoClient.getExchangeRate.mockRejectedValue(
        new Error('API Error'),
      );

      const result = await service.getExchangeRateWithCache(currency);

      expect(result.rate).toBe(staleRate);
      expect(result.source).toBe(RateSource.CACHE);
    });

    it('должен выбросить исключение если нет кэша и API недоступен', async () => {
      const currency = 'EUR';

      redis.get.mockResolvedValue(null);
      coinGeckoClient.getExchangeRate.mockRejectedValue(
        new Error('API Error'),
      );

      await expect(service.getExchangeRateWithCache(currency)).rejects.toThrow(
        CurrencyNotSupportedException,
      );
    });
  });

  describe('Формат ключей кэша - ТЗ требование', () => {
    it('должен использовать паттерн exchange_rate:{currency}', async () => {
      const currencies = ['USD', 'EUR', 'GBP'];

      for (const currency of currencies) {
        redis.get.mockResolvedValue(null);
        coinGeckoClient.getExchangeRate.mockResolvedValue(1.5);

        await service.getExchangeRateWithCache(currency);

        expect(redis.setex).toHaveBeenCalledWith(
          `exchange_rate:${currency}`,
          300,
          '1.5',
        );
      }
    });
  });
});

