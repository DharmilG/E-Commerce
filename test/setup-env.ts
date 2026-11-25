process.env.NODE_ENV ??= 'test';
process.env.DATABASE_URL ??=
  'postgresql://ecom:ecom@localhost:5433/ecom_import_test';
process.env.KAFKA_BROKERS ??= 'localhost:9092';
process.env.JWT_SECRET ??= 'e2e-jwt-secret-at-least-32-characters-long';
process.env.DISABLE_OUTBOX_RELAY = 'true';
