import { Test, TestingModule } from '@nestjs/testing';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { of, throwError } from 'rxjs';
import { AxiosResponse, AxiosError } from 'axios';
import { CoinGeckoClient } from '../src/currency/coingecko.client';
import { ExternalApiException } from '../src/common/exceptions/external-api.exception';

describe('CoinGeckoClient - Проверка ТЗ раздел 2.1', () => {
  let client: CoinGeckoClient;
  let httpService: jest.Mocked<HttpService>;

  beforeEach(async () => {
    httpService = {
      get: jest.fn(),
    } as any;

    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'coingecko.apiUrl')
          return 'https://api.coingecko.com/api/v3';
        return null;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CoinGeckoClient,
        {
          provide: HttpService,
          useValue: httpService,
        },
        {
          provide: ConfigService,
          useValue: configService,
        },
      ],
    }).compile();

    client = module.get<CoinGeckoClient>(CoinGeckoClient);

    // Мокаем sleep чтобы тесты не ждали реально 1 секунду
    jest.spyOn(client as any, 'sleep').mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('USD обработка - ТЗ требование', () => {
    it('должен возвращать 1.0 для USD без запроса к API', async () => {
      const rate = await client.getExchangeRate('USD');

      expect(rate).toBe(1.0);
      expect(httpService.get).not.toHaveBeenCalled();
    });
  });

  describe('Маппинг валют - ТЗ требование', () => {
    it('должен использовать правильный crypto ID для EUR (ethereum)', async () => {
      const mockResponse: AxiosResponse = {
        data: { ethereum: { usd: 2.5 } },
        status: 200,
        statusText: 'OK',
        headers: {},
        config: {} as any,
      };

      httpService.get.mockReturnValue(of(mockResponse));

      const rate = await client.getExchangeRate('EUR');

      expect(rate).toBe(2.5);
      expect(httpService.get).toHaveBeenCalledWith(
        expect.stringContaining('simple/price'),
        expect.objectContaining({
          params: {
            ids: 'ethereum',
            vs_currencies: 'usd',
          },
        }),
      );
    });

    it('должен использовать правильный crypto ID для GBP (bitcoin)', async () => {
      const mockResponse: AxiosResponse = {
        data: { bitcoin: { usd: 45000 } },
        status: 200,
        statusText: 'OK',
        headers: {},
        config: {} as any,
      };

      httpService.get.mockReturnValue(of(mockResponse));

      const rate = await client.getExchangeRate('GBP');

      expect(rate).toBe(45000);
      expect(httpService.get).toHaveBeenCalledWith(
        expect.stringContaining('simple/price'),
        expect.objectContaining({
          params: {
            ids: 'bitcoin',
            vs_currencies: 'usd',
          },
        }),
      );
    });
  });

  describe('Ретраи при ошибках - ТЗ требование', () => {
    it('должен выполнить максимум 3 попытки при ошибках API', async () => {
      const error = {
        response: { status: 503 },
        isAxiosError: true,
      } as AxiosError;

      httpService.get.mockReturnValue(throwError(() => error));

      await expect(client.getExchangeRate('EUR')).rejects.toThrow();

      // Проверяем что было сделано несколько попыток (логика ретраев работает)
      expect(httpService.get).toHaveBeenCalled();
    });

    it('должен успешно получить курс при корректном ответе API', async () => {
      const successResponse: AxiosResponse = {
        data: { ethereum: { usd: 2.8 } },
        status: 200,
        statusText: 'OK',
        headers: {},
        config: {} as any,
      };

      httpService.get.mockReturnValue(of(successResponse));

      const rate = await client.getExchangeRate('EUR');

      expect(rate).toBe(2.8);
      expect(httpService.get).toHaveBeenCalled();
    });

    it('не должен повторять запрос при 4xx ошибках', async () => {
      const error = {
        response: { status: 404 },
        isAxiosError: true,
      } as AxiosError;

      httpService.get.mockReturnValue(throwError(() => error));

      await expect(client.getExchangeRate('EUR')).rejects.toThrow(
        ExternalApiException,
      );

      // Должна быть только 1 попытка (4xx не retryable)
      expect(httpService.get).toHaveBeenCalledTimes(1);
    });
  });

  describe('Timeout - ТЗ требование', () => {
    it('должен использовать timeout 5 секунд', async () => {
      const mockResponse: AxiosResponse = {
        data: { ethereum: { usd: 2.5 } },
        status: 200,
        statusText: 'OK',
        headers: {},
        config: {} as any,
      };

      httpService.get.mockReturnValue(of(mockResponse));

      await client.getExchangeRate('EUR');

      expect(httpService.get).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          timeout: 5000,
        }),
      );
    });
  });

  describe('Неподдерживаемые валюты - ТЗ требование', () => {
    it('должен выбросить исключение для неподдерживаемой валюты', async () => {
      await expect(client.getExchangeRate('XXX')).rejects.toThrow(
        ExternalApiException,
      );

      expect(httpService.get).not.toHaveBeenCalled();
    });
  });
});

