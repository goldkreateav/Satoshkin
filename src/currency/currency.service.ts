import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRedis } from '@nestjs-modules/ioredis';
import Redis from 'ioredis';
import { CoinGeckoClient } from './coingecko.client';
import { CurrencyNotSupportedException } from '../common/exceptions/currency-not-supported.exception';
import { RateSource } from '../orders/entities/order.entity';

export interface ExchangeRateResult {
  rate: number;
  source: RateSource;
}

@Injectable()
export class CurrencyService {
  private readonly logger = new Logger(CurrencyService.name);
  private readonly cacheTtlSeconds: number;

  constructor(
    @InjectRedis() private readonly redis: Redis,
    private readonly coinGeckoClient: CoinGeckoClient,
    private readonly configService: ConfigService,
  ) {
    this.cacheTtlSeconds = this.configService.get<number>('cache.ttlSeconds')!;
  }

  async getExchangeRateWithCache(currency: string): Promise<ExchangeRateResult> {
    const upperCurrency = currency.toUpperCase();
    const cacheKey = `exchange_rate:${upperCurrency}`;

    try {
      // Check cache first
      const cachedRate = await this.redis.get(cacheKey);
      if (cachedRate) {
        const rate = parseFloat(cachedRate);
        this.logger.log(`Using cached rate for ${upperCurrency}: ${rate}`);
        return { rate, source: RateSource.CACHE };
      }

      // Fetch from external API
      this.logger.log(`Cache miss for ${upperCurrency}, fetching from API`);
      const rate = await this.coinGeckoClient.getExchangeRate(upperCurrency);

      // Save to cache
      await this.redis.setex(cacheKey, this.cacheTtlSeconds, rate.toString());
      this.logger.log(`Cached rate for ${upperCurrency}: ${rate} (TTL: ${this.cacheTtlSeconds}s)`);

      return { rate, source: RateSource.LIVE };
    } catch (error) {
      // On error, try to use stale cache (even expired)
      this.logger.warn(
        `Error fetching rate for ${upperCurrency}, checking for stale cache: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );

      const staleRate = await this.redis.get(cacheKey);
      if (staleRate) {
        const rate = parseFloat(staleRate);
        this.logger.log(
          `Using stale cached rate for ${upperCurrency} after API error: ${rate}`,
        );
        return { rate, source: RateSource.CACHE };
      }

      // No cache available, throw exception
      this.logger.error(`No cache available for ${upperCurrency}, cannot process order`);
      throw new CurrencyNotSupportedException(upperCurrency);
    }
  }
}


