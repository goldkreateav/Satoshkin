import { BadRequestException } from '@nestjs/common';

export class CurrencyNotSupportedException extends BadRequestException {
  constructor(currency: string) {
    super(`Currency ${currency} is not supported or exchange rate unavailable`);
  }
}


