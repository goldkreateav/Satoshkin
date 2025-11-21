import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { ConfigModule } from '@nestjs/config';
import { CurrencyService } from './currency.service';
import { CoinGeckoClient } from './coingecko.client';

@Module({
  imports: [HttpModule, ConfigModule],
  providers: [CurrencyService, CoinGeckoClient],
  exports: [CurrencyService],
})
export class CurrencyModule {}


