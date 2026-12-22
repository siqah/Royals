export type AppConfig = {
  nodeEnv: string;
  isProduction: boolean;
  port: number;
  databaseUrl: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  accessTtlSec: number;
  refreshTtlSec: number;
  corsOrigins: string[];
  cookieSecure: boolean;
  bcryptRounds: number;
  paystackSecretKey: string;
  paystackPublicKey: string;
  paystackCallbackUrl: string;
  paystackMock: boolean;
  uploadDir: string;
  imageMaxBytes: number;
  videoMaxBytes: number;
  rateLimitWindowMs: number;
  rateLimitMax: number;
  authRateLimitMax: number;
  trustProxy: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  smtpFrom: string;
  appUrl: string;
  shopName: string;
  shopAddress: string;
  shopPhone: string;
  shopKraPin: string;
  vatRegistered: boolean;
  mpesaMock: boolean;
  mpesaBaseUrl: string;
  mpesaConsumerKey: string;
  mpesaConsumerSecret: string;
  mpesaShortcode: string;
  mpesaPasskey: string;
  mpesaCallbackUrl: string;
  mpesaCallbackSecret: string;
  storageDriver: 'local' | 's3';
  s3Bucket: string;
  s3Region: string;
  s3Endpoint: string;
  s3AccessKeyId: string;
  s3SecretAccessKey: string;
  s3PublicBaseUrl: string;
  s3ForcePathStyle: boolean;
};

function required(name: string, minLength = 1): string {
  const value = process.env[name];
  if (!value || value.trim().length < minLength) {
    throw new Error(`Environment variable ${name} is required`);
  }
  return value.trim();
}

export function getConfig(): AppConfig {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';
  const mockRequested = process.env.PAYSTACK_MOCK === 'true';
  const paystackSecretKey = process.env.PAYSTACK_SECRET_KEY?.trim() || '';
  const paystackPublicKey = process.env.PAYSTACK_PUBLIC_KEY?.trim() || '';
  const mpesaReady = Boolean(
    process.env.MPESA_CONSUMER_KEY?.trim()
    && process.env.MPESA_CONSUMER_SECRET?.trim()
    && process.env.MPESA_SHORTCODE?.trim()
    && process.env.MPESA_PASSKEY?.trim()
    && process.env.MPESA_CALLBACK_URL?.trim()
    && process.env.MPESA_CALLBACK_SECRET?.trim(),
  );
  const jwtAccessSecret = process.env.JWT_ACCESS_SECRET?.trim() || '';
  const jwtRefreshSecret = process.env.JWT_REFRESH_SECRET?.trim() || '';
  if (jwtAccessSecret.length < 32 || jwtRefreshSecret.length < 32) {
    throw new Error('JWT secrets must be set before the API starts');
  }
  const s3Bucket = process.env.S3_BUCKET?.trim() || '';
  const s3Endpoint = process.env.S3_ENDPOINT?.trim().replace(/\/$/, '') || '';
  const s3PublicBaseUrl = process.env.S3_PUBLIC_BASE_URL?.trim().replace(/\/$/, '') || '';
  const s3AccessKeyId = process.env.S3_ACCESS_KEY_ID?.trim() || '';
  const s3SecretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim() || '';
  const s3Region = process.env.S3_REGION?.trim() || 'auto';
  const storageDriver = s3Bucket ? 's3' : 'local';
  if (storageDriver === 's3') {
    if (!s3AccessKeyId || !s3SecretAccessKey) {
      throw new Error('S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are required when S3_BUCKET is set');
    }
  }

  return {
    nodeEnv,
    isProduction,
    port: Number(process.env.PORT || 4000),
    databaseUrl: required('DATABASE_URL'),
    jwtAccessSecret,
    jwtRefreshSecret,
    accessTtlSec: Number(process.env.ACCESS_TTL_SEC || 60 * 15),
    refreshTtlSec: Number(process.env.REFRESH_TTL_SEC || 60 * 60 * 24 * 7),
    corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:8080,http://127.0.0.1:8080')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProduction,
    bcryptRounds: Number(process.env.BCRYPT_ROUNDS || 12),
    paystackSecretKey,
    paystackPublicKey,
    paystackCallbackUrl: process.env.PAYSTACK_CALLBACK_URL?.trim() || '',
    paystackMock: mockRequested && !isProduction,
    uploadDir: process.env.UPLOAD_DIR || (process.env.CURSOR_APP_ID || process.env.VERCEL ? '/tmp/grenel-uploads' : 'uploads'),
    imageMaxBytes: Number(process.env.IMAGE_MAX_BYTES || 8 * 1024 * 1024),
    videoMaxBytes: Number(process.env.VIDEO_MAX_BYTES || 50 * 1024 * 1024),
    rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),
    rateLimitMax: Number(process.env.RATE_LIMIT_MAX || 300),
    authRateLimitMax: Number(process.env.AUTH_RATE_LIMIT_MAX || 20),
    trustProxy: process.env.TRUST_PROXY === 'true' || Boolean(process.env.CURSOR_APP_ID?.trim()),
    smtpHost: process.env.SMTP_HOST?.trim() || '',
    smtpPort: Number(process.env.SMTP_PORT || 587),
    smtpUser: process.env.SMTP_USER?.trim() || '',
    smtpPass: process.env.SMTP_PASS || '',
    smtpFrom: process.env.SMTP_FROM?.trim() || '',
    appUrl: (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, ''),
    shopName: process.env.SHOP_NAME?.trim() || 'Grenel Boutique',
    shopAddress: process.env.SHOP_ADDRESS?.trim() || 'Digital Shopping Mall, Moi Avenue - Shop G32, Nairobi',
    shopPhone: process.env.SHOP_PHONE?.trim() || '+254 724 797975 / +254 769 079067',
    shopKraPin: process.env.SHOP_KRA_PIN?.trim().toUpperCase() || '',
    vatRegistered: process.env.SHOP_VAT_REGISTERED !== 'false',
    mpesaMock: !isProduction && !mpesaReady && process.env.MPESA_MOCK !== 'false',
    mpesaBaseUrl: (process.env.MPESA_BASE_URL || 'https://sandbox.safaricom.co.ke').replace(/\/$/, ''),
    mpesaConsumerKey: process.env.MPESA_CONSUMER_KEY?.trim() || '',
    mpesaConsumerSecret: process.env.MPESA_CONSUMER_SECRET?.trim() || '',
    mpesaShortcode: process.env.MPESA_SHORTCODE?.trim() || '',
    mpesaPasskey: process.env.MPESA_PASSKEY?.trim() || '',
    mpesaCallbackUrl: process.env.MPESA_CALLBACK_URL?.trim() || '',
    mpesaCallbackSecret: process.env.MPESA_CALLBACK_SECRET?.trim() || '',
    storageDriver,
    s3Bucket,
    s3Region,
    s3Endpoint,
    s3AccessKeyId,
    s3SecretAccessKey,
    s3PublicBaseUrl,
    s3ForcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
  };
}
