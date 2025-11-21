import { DataSource } from 'typeorm';
import { config } from 'dotenv';
import { Order } from '../orders/entities/order.entity';

config();

export const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432', 10),
  username: process.env.DB_USERNAME || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
  database: process.env.DB_DATABASE || 'orders_db',
  entities: [Order],
  migrations: ['src/database/migrations/*.ts'],
  synchronize: false,
});


