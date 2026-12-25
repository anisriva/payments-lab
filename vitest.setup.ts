// Test-only values — never real keys. DATABASE_URL must point at a scratch database.
const env: Record<string, string> = {
  APP_BASE_URL: 'https://lab.example.com',
  PAYMENT_ENVIRONMENT: 'test',
  CREDENTIALS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  RAZORPAY_KEY_ID: 'rzp_test_platform',
  RAZORPAY_KEY_SECRET: 'platform-key-secret',
  RAZORPAY_WEBHOOK_SECRET: 'platform-webhook-secret',
  DODO_API_KEY: 'dodo_test_platform',
  DODO_WEBHOOK_SECRET: 'whsec_' + Buffer.from('dodo-platform-secret').toString('base64'),
};
Object.assign(process.env, env);
const host = new URL(process.env.DATABASE_URL ?? 'postgres://missing').hostname;
if (!['localhost', '127.0.0.1'].includes(host)) throw new Error('Tests write data: point DATABASE_URL at a local scratch database');
