# Order Processing Service

Backend-сервис на Node.js и TypeScript для обработки заказов с интеграцией внешнего API курсов валют.

## Описание

Сервис принимает заказы через HTTP API, ставит их в очередь на фоновую обработку, получает актуальные курсы валют от CoinGecko API, применяет бизнес-правила проверки и сохраняет результаты в PostgreSQL.

## Технологии

- **Node.js** с **TypeScript**
- **NestJS** - фреймворк для построения серверных приложений
- **PostgreSQL** - хранение заказов
- **Redis** - очередь задач (BullMQ) и кэширование курсов валют
- **BullMQ** - обработка фоновых задач
- **TypeORM** - ORM для работы с базой данных
- **CoinGecko API** - источник курсов валют

## Требования

- Node.js 18+ 
- Docker и Docker Compose
- npm или yarn

## Установка и запуск

### 1. Клонирование репозитория и установка зависимостей

```bash
npm install
```

### 2. Настройка окружения

Создайте файл `.env` в корне проекта на основе `env.example`:

```bash
copy env.example .env
```

Или вручную создайте файл `.env` со следующим содержимым:

```env
PORT=3000

DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=postgres
DB_DATABASE=orders_db

REDIS_HOST=localhost
REDIS_PORT=6379

COINGECKO_API_URL=https://api.coingecko.com/api/v3
CACHE_TTL_SECONDS=300
```

### 3. Запуск инфраструктуры (PostgreSQL и Redis)

#### Вариант A: С использованием Docker (рекомендуется)

Убедитесь, что Docker Desktop установлен и запущен, затем выполните:

```bash
# Для старых версий Docker
docker-compose up -d

# Для новых версий Docker (Docker Desktop)
docker compose up -d
```

Проверьте, что контейнеры запущены:

```bash
docker compose ps
```

#### Вариант B: Локальная установка (без Docker)

Если Docker не установлен, установите PostgreSQL и Redis локально:

**PostgreSQL:**
1. Скачайте и установите PostgreSQL 15 с [официального сайта](https://www.postgresql.org/download/windows/)
2. При установке укажите пароль `postgres` для пользователя `postgres`
3. Создайте базу данных `orders_db`:
   ```bash
   psql -U postgres
   CREATE DATABASE orders_db;
   \q
   ```

**Redis:**
1. Скачайте Redis для Windows с [GitHub](https://github.com/microsoftarchive/redis/releases)
2. Установите и запустите Redis как службу Windows
3. Или используйте [Memurai](https://www.memurai.com/) - совместимую альтернативу Redis для Windows

После установки PostgreSQL и Redis локально, убедитесь, что в `.env` файле указаны правильные параметры подключения (по умолчанию они уже настроены для локального подключения)

### 4. Запуск миграций базы данных

Примените миграции для создания таблиц:

```bash
npm run migration:run
```

### 5. Запуск HTTP сервера

В первом терминале запустите HTTP API:

```bash
npm run start:dev
```

Сервер будет доступен по адресу: `http://localhost:3000`

### 6. Запуск воркера

Во втором терминале запустите фоновый обработчик заказов:

```bash
npm run worker:dev
```

## Примеры использования

### Создание заказа

**POST** `/orders`

Создает новый заказ и ставит его в очередь на обработку.

**Тело запроса:**

```json
{
  "amount": 50.00,
  "currency": "EUR",
  "customerId": "customer-123"
}
```

**Ответ (201 Created):**

```json
{
  "orderId": "550e8400-e29b-41d4-a716-446655440000",
  "status": "pending"
}
```

**Примеры запросов с разными валютами:**

```bash
# Заказ в EUR (Ethereum курс)
curl -X POST http://localhost:3000/orders \
  -H "Content-Type: application/json" \
  -d "{\"amount\": 50, \"currency\": \"EUR\", \"customerId\": \"customer-123\"}"

# Заказ в USD
curl -X POST http://localhost:3000/orders \
  -H "Content-Type: application/json" \
  -d "{\"amount\": 150, \"currency\": \"USD\", \"customerId\": \"customer-456\"}"

# Заказ в GBP (Bitcoin курс)
curl -X POST http://localhost:3000/orders \
  -H "Content-Type: application/json" \
  -d "{\"amount\": 0.05, \"currency\": \"GBP\", \"customerId\": \"customer-789\"}"
```

### Получение информации о заказе

**GET** `/orders/:orderId`

Возвращает информацию о заказе.

**Ответ при статусе pending/processing:**

```json
{
  "orderId": "550e8400-e29b-41d4-a716-446655440000",
  "status": "processing"
}
```

**Ответ при финальном статусе (approved/needs_manual_review/rejected/invalid):**

```json
{
  "orderId": "550e8400-e29b-41d4-a716-446655440000",
  "status": "approved",
  "amount": 50,
  "currency": "EUR",
  "amountUsd": 123.45,
  "exchangeRate": 2.469,
  "rateSource": "live",
  "createdAt": "2024-01-15T10:30:00.000Z",
  "processedAt": "2024-01-15T10:30:05.000Z"
}
```

**Пример запроса:**

```bash
curl http://localhost:3000/orders/550e8400-e29b-41d4-a716-446655440000
```

## Бизнес-логика обработки

После создания заказа воркер выполняет следующие шаги:

1. **Получение курса валюты:**
   - Проверяет кэш Redis (актуален 5 минут)
   - При отсутствии в кэше запрашивает CoinGecko API
   - При ошибке API использует устаревший кэш, если доступен
   - Поддерживается до 3 попыток при временных ошибках (5xx, сетевые)

2. **Применение правил:**
   - `amount <= 0` → **INVALID**
   - Курс недоступен → **INVALID**
   - `amountUsd < 100` → **APPROVED**
   - `100 <= amountUsd <= 1000` → **NEEDS_MANUAL_REVIEW**
   - `amountUsd > 1000` → **REJECTED**

3. **Сохранение результата:**
   - Обновляет заказ в БД с финальным статусом
   - Сохраняет курс, источник курса (live/cache) и сумму в USD
   - Фиксирует время завершения обработки

## Поддерживаемые валюты

Сервис поддерживает следующие валюты (маппинг на CoinGecko crypto IDs):

- **USD** - курс 1.0 (без запроса к API)
- **EUR** - использует курс Ethereum
- **GBP** - использует курс Bitcoin
- **BTC** - использует курс Bitcoin
- **ETH** - использует курс Ethereum

## Скрипты

```bash
# Разработка
npm run start:dev          # Запуск HTTP сервера в режиме разработки
npm run worker:dev         # Запуск воркера в режиме разработки

# Production сборка
npm run build              # Компиляция TypeScript в JavaScript
npm run start:prod         # Запуск HTTP сервера (production)
npm run worker:prod        # Запуск воркера (production)

# База данных
npm run migration:run      # Применить миграции
npm run migration:revert   # Откатить последнюю миграцию
npm run migration:generate # Сгенерировать миграцию

# Тестирование
npm test                   # Запуск unit тестов
npm run test:watch         # Запуск тестов в watch режиме
npm run test:cov           # Запуск тестов с покрытием
npm run test:e2e           # Запуск E2E тестов

# Линтинг и форматирование
npm run lint               # Проверка кода с ESLint
npm run format             # Форматирование кода с Prettier
```

## Структура проекта

```
src/
├── main.ts                           # HTTP сервер
├── worker.ts                         # Worker процесс
├── app.module.ts                     # Корневой модуль
├── config/
│   └── configuration.ts              # Конфигурация приложения
├── orders/
│   ├── orders.module.ts              # Модуль заказов
│   ├── orders.controller.ts          # HTTP контроллер
│   ├── orders.service.ts             # Бизнес-логика
│   ├── orders.processor.ts           # BullMQ процессор
│   ├── entities/
│   │   └── order.entity.ts           # Entity заказа
│   └── dto/
│       ├── create-order.dto.ts       # DTO создания заказа
│       └── order-response.dto.ts     # DTO ответа
├── currency/
│   ├── currency.module.ts            # Модуль валют
│   ├── currency.service.ts           # Сервис с кэшированием
│   └── coingecko.client.ts           # HTTP клиент CoinGecko
├── common/
│   ├── exceptions/                   # Кастомные исключения
│   │   ├── order-not-found.exception.ts
│   │   ├── currency-not-supported.exception.ts
│   │   └── external-api.exception.ts
│   └── filters/
│       └── global-exception.filter.ts # Глобальный обработчик ошибок
└── database/
    ├── data-source.ts                # TypeORM DataSource
    └── migrations/                   # Миграции БД
        └── 1700000000000-CreateOrdersTable.ts
```

## Логирование

Сервис логирует следующие события:

- Создание заказа (orderId, customerId, amount, currency)
- Начало обработки воркером
- Запросы к CoinGecko API (валюта, результат)
- Использование кэша (hit/miss, stale)
- Ошибки внешнего API, БД, очереди
- Финальный статус заказа

## Тестирование

Проект содержит комплексные тесты для проверки соответствия ТЗ:

- **Unit тесты** - бизнес-логика, сервисы, клиенты
- **E2E тесты** - полный цикл работы API

```bash
# Unit тесты
npm test

# E2E тесты (требуется запущенная БД и Redis)
npm run test:e2e

# Покрытие кода
npm run test:cov
```

## Остановка и очистка

### Остановка сервисов

```bash
# Остановите HTTP сервер и воркер (Ctrl+C в соответствующих терминалах)

# Если используется Docker, остановите контейнеры:
docker compose down

# Полная очистка (включая данные):
docker compose down -v
```

### Если используется локальная установка

Остановите службы PostgreSQL и Redis через Windows Services или командную строку

## Troubleshooting

### Проблема: Docker не установлен или не запущен

**Симптом:** `docker: command not found` или подобные ошибки

**Решение:**
1. Установите [Docker Desktop для Windows](https://www.docker.com/products/docker-desktop/)
2. Запустите Docker Desktop
3. Дождитесь полного запуска (индикатор в трее должен стать зеленым)
4. Повторите команду `docker compose up -d`

Альтернативно, используйте локальную установку PostgreSQL и Redis (см. инструкции выше)

### Проблема: Ошибка подключения к PostgreSQL (код 28P01)

**Симптом:** `пользователь "postgres" не смог пройти аутентификацию`

**Решение:**

Если используется Docker:
```bash
# Пересоздайте контейнеры
docker compose down -v
docker compose up -d

# Подождите 10-15 секунд, пока PostgreSQL полностью запустится
# Проверьте статус:
docker compose ps
docker compose logs postgres
```

Если используется локальная установка:
1. Убедитесь, что служба PostgreSQL запущена (Services → PostgreSQL)
2. Проверьте пароль в `.env` файле (должен совпадать с паролем при установке)
3. Попробуйте подключиться вручную: `psql -U postgres -h localhost`

### Проблема: Ошибка подключения к Redis

**Решение:** Проверьте статус Redis:

```bash
docker-compose ps
docker-compose logs redis
```

### Проблема: Миграции не применяются

**Решение:** Убедитесь, что PostgreSQL запущен, затем:

```bash
npm run migration:run
```

### Проблема: Ошибки CoinGecko API (rate limiting)

**Решение:** Сервис автоматически использует кэш при ошибках API. Кэш хранится 5 минут и может быть использован даже после истечения срока при недоступности API.

## Production Deploy

Для production развертывания:

1. Соберите проект:
```bash
npm run build
```

2. Запустите HTTP сервер:
```bash
npm run start:prod
```

3. Запустите воркер (в отдельном процессе):
```bash
npm run worker:prod
```

Рекомендуется использовать process manager (PM2, systemd) для управления процессами и автоматического перезапуска.

## Лицензия

MIT

