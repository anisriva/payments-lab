# payments-lab

The working reference for payments in Folio: Razorpay, Dodo Payments and Stripe behind one interface, for two audiences.

- **Platform:** a creator pays Folio (plans, AI credits).
- **Project (BYOP):** a buyer pays a creator, straight into the creator's own provider account.

| Read | For |
|---|---|
| [`docs/PAYMENTS.md`](docs/PAYMENTS.md) | How it works, provider facts, what is proven, and how to move it into Folio |
| [`docs/skills/be/12.payment-adapters.md`](docs/skills/be/12.payment-adapters.md) | Rules for backend payment code |
| [`docs/skills/fe/9.payments-ui.md`](docs/skills/fe/9.payments-ui.md) | Rules for payment screens |
| [`docs/skills/be/11.payment-provider-research.md`](docs/skills/be/11.payment-provider-research.md) | How to research and add a provider |

## Run it

```bash
cp .env.example .env        # fill it in
docker compose up -d        # Postgres on 5434
npm install
npm run db:push && npm run db:custom-ddl && npm run seed:static && npm run seed:transactional
npm run dev
```

## Check it

```bash
npm run typecheck && npm run lint
DATABASE_URL=<a local scratch database, pushed and seeded> npm test
npm run build
```

The tests run every payment flow against a real database and in-memory versions of the three provider APIs. They write data, so they refuse any host but localhost.
