import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { AxiosError } from 'axios';
import { ExternalApiException } from '../common/exceptions/external-api.exception';

@Injectable()
export class CoinGeckoClient {
  private readonly logger = new Logger(CoinGeckoClient.name);
  private readonly apiUrl: string;
  private readonly currencyMapping: Record<string, string> = {
    EUR: 'ethereum',
    GBP: 'bitcoin',
    BTC: 'bitcoin',
    ETH: 'ethereum',
  };

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {
    this.apiUrl = this.configService.get<string>('coingecko.apiUrl')!;
  }

  async getExchangeRate(currency: string): Promise<number> {
    const upperCurrency = currency.toUpperCase();

    // USD always returns 1.0
    if (upperCurrency === 'USD') {
      this.logger.log(`Currency USD, returning rate 1.0`);
      return 1.0;
    }

    // Map currency to CoinGecko crypto ID
    const cryptoId = this.currencyMapping[upperCurrency];
    if (!cryptoId) {
      this.logger.warn(`Currency ${upperCurrency} not supported`);
      throw new ExternalApiException(`Currency ${upperCurrency} not supported`);
    }

    const maxRetries = 3; // 1 initial + 2 retries
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        this.logger.log(
          `Requesting exchange rate for ${upperCurrency} (${cryptoId}), attempt ${attempt}/${maxRetries}`,
        );

        const response = await firstValueFrom(
          this.httpService.get(`${this.apiUrl}/simple/price`, {
            params: {
              ids: cryptoId,
              vs_currencies: 'usd',
            },
            timeout: 5000,
          }),
        );

        if (response.data && response.data[cryptoId] && response.data[cryptoId].usd) {
          const rate = response.data[cryptoId].usd;
          this.logger.log(`Successfully fetched rate for ${upperCurrency}: ${rate}`);
          return rate;
        } else {
          throw new ExternalApiException(
            `Invalid response format from CoinGecko for ${upperCurrency}`,
          );
        }
      } catch (error) {
        lastError = error as Error;
        const isRetryable = this.isRetryableError(error);

        this.logger.warn(
          `Attempt ${attempt}/${maxRetries} failed for ${upperCurrency}: ${
            error instanceof Error ? error.message : 'Unknown error'
          }`,
        );

        if (attempt < maxRetries && isRetryable) {
          // Wait 1 second before retry
          await this.sleep(1000);
          continue;
        }

        // Last attempt or non-retryable error
        break;
      }
    }

    // All attempts failed
    if (lastError instanceof ExternalApiException) {
      throw lastError;
    }

    throw new ExternalApiException(
      `Failed to fetch exchange rate for ${upperCurrency} after ${maxRetries} attempts`,
      lastError?.message,
    );
  }

  private isRetryableError(error: any): boolean {
    if (error instanceof AxiosError) {
      // Retry on network errors or 5xx status codes
      if (!error.response) {
        return true; // Network error
      }
      const status = error.response.status;
      return status >= 500 && status < 600;
    }
    // Retry on timeout errors
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
      return true;
    }
    return false;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}


