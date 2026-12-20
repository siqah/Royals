import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    fileParallelism: false,
    hookTimeout: 30000,
    testTimeout: 20000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgres://royals:royals@localhost:5432/royals_test',
      JWT_ACCESS_SECRET: 'test-access-secret-must-be-32-characters',
      JWT_REFRESH_SECRET: 'test-refresh-secret-must-be-32-characters',
      CORS_ORIGINS: 'http://localhost:5173,http://127.0.0.1:5173',
      PAYSTACK_MOCK: 'true',
      PAYSTACK_SECRET_KEY: 'sk_test_ci_only_not_a_live_key',
      PAYSTACK_PUBLIC_KEY: 'pk_test_ci_only_not_a_live_key',
      BCRYPT_ROUNDS: '4',
      RATE_LIMIT_MAX: '10000',
      AUTH_RATE_LIMIT_MAX: '1000',
      UPLOAD_DIR: 'uploads-test',
      AUTO_MIGRATE: 'false',
      MPESA_MOCK: 'true',
    },
  },
});
