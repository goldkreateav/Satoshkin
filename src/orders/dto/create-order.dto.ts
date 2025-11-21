import { IsNotEmpty, IsNumber, IsString, Length, Min } from 'class-validator';

export class CreateOrderDto {
  @IsNumber()
  @IsNotEmpty()
  @Min(0.01, { message: 'Amount must be greater than 0' })
  amount: number;

  @IsString()
  @IsNotEmpty()
  @Length(3, 3, { message: 'Currency must be a 3-letter ISO code' })
  currency: string;

  @IsString()
  @IsNotEmpty()
  customerId: string;
}


