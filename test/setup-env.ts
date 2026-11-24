process.env.NODE_ENV ??= 'test';
process.env.DATABASE_URL ??=
  'postgresql://ecom:ecom@localhost:5433/ecom_notify_test';
process.env.KAFKA_BROKERS ??= 'localhost:9092';
process.env.DISABLE_OUTBOX_RELAY = 'true';
