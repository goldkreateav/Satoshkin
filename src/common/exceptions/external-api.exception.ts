import { HttpException, HttpStatus } from '@nestjs/common';

export class ExternalApiException extends HttpException {
  constructor(message: string, details?: any) {
    super(
      {
        statusCode: HttpStatus.BAD_GATEWAY,
        message: `External API error: ${message}`,
        details,
      },
      HttpStatus.BAD_GATEWAY,
    );
  }
}


