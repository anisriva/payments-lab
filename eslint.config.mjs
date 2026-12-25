import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
    ],
  },
  {
    rules: {
      // `_name` = deliberately unused (base-class defaults, stand-ins, dropped fields)
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/lib/common/payments/core/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['next', 'next/*', '@prisma/*', '@/*'],
            message: 'payments/core must stay framework-free.' },
          { regex: '(^|/)(db|generated|services)(/|$)',
            message: 'payments/core must not reach into db, generated or services.' },
        ],
      }],
    },
  },
  {
    // Browser-safe adapter files may never import the provider class, events or a server SDK
    files: [
      'src/lib/common/payments/core/adapters/*/manifest.ts',
      'src/lib/common/payments/core/adapters/*/credentials.ts',
      'src/lib/common/payments/core/adapters/*/client.ts',
      'src/lib/common/payments/core/registry.client.ts',
    ],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { regex: '^(razorpay|stripe|paypal|dodopayments|@paypal/|@stripe/)',
            message: 'Server SDKs are only allowed in the adapter\'s provider.ts.' },
          { regex: 'adapters/[^/]+/(provider|events)$',
            message: 'Browser-safe adapter files cannot import provider.ts or events.ts.' },
          { group: ['next', 'next/*', '@prisma/*', '@/generated/*', '@/lib/common/connectors/*'],
            message: 'Browser-safe adapter files stay server-free.' },
        ],
      }],
    },
  },
  {
    // Only the core knows providers: everything else asks a manifest or a feature
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/lib/common/payments/**', '**/__tests__/**'],
    rules: {
      'no-restricted-syntax': ['error', {
        selector: "BinaryExpression[operator=/^[!=]==?$/] > Literal[value=/^(razorpay|dodo|stripe|paypal)$/]",
        message: 'Do not branch on a provider key — use manifest features or facts (12.payment-adapters.md).',
      }],
    },
  },
  {
    files: ['src/lib/**/services/**/*.ts'],
    ignores: ['**/__tests__/**'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['@/lib/common/connectors/prisma'],
            message: 'Services receive PrismaClient via the constructor (4.service.md).' },
        ],
      }],
    },
  },
];

export default eslintConfig;
