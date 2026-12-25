# Phase 2 experiment results

## Round 2 — Stripe permission-probes.http (key before Coupons/Refunds changes)

### E-S7.1 `POST /v1/coupons` `{percent_off: 0, duration: once}`

**403** — `more_permissions_required`: "The provided key 'rk_test_...JPVL' does not have the required permissions… Enabling Coupons Write ('coupon_write') permissions on this key would allow this request to continue." Machine-readable: `code = more_permissions_required`, message names `coupon_write`.

### E-S7.2 `POST /v1/refunds` `{payment_intent: "pi_3UofbURrtpjlwLuH1TfCac3p"}` (already fully refunded PI)

**403** — `more_permissions_required`: "…Enabling Charges and Refunds Write ('charge_write') permissions on this key would allow this request to continue."

→ Missing permission is named `charge_write` (Stripe groups refunds under Charges Write). The probe is safe — a fully refunded PI can never be refunded again, so nothing is created when the key does have permission (expected then: `400 charge_already_refunded`).

First probe attempt (`pi_folio_probe_does_not_exist`) was inconclusive — an unknown `payment_intent` returns `404 resource_missing` **before** the permission check, so it said nothing about Refunds Write.

Probe conclusion: `403 more_permissions_required` cleanly distinguishes "no permission" from "has permission, bad input" (`400`/`404`), but only when the probe object actually exists — probes must use already-refunded/existing resources so permission checks run first.


Run: 2026-12-20 via curl against `.env` values. Secrets never recorded.
Note: `STRIPE_EXPERIMENT_KEY`, `STRIPE_TEST_PLAN_PRICE_ID`, `DODO_TEST_*` are absent from `.env`; substitutions noted per test.

## Stripe — refund-matching.http

### E-S4 `GET /v1/invoice_payments?invoice=in_1UoeZqRrtpjlwLuHo9EdtzPH` (creator/restricted key)

**200**

```json
{
  "object": "list",
  "data": [
    {
      "id": "inpay_1UoeZtRrtpjlwLuHaU9PQYxU",
      "object": "invoice_payment",
      "amount_paid": 10000,
      "amount_requested": 10000,
      "created": 1800433717,
      "currency": "inr",
      "invoice": "in_1UoeZqRrtpjlwLuHo9EdtzPH",
      "is_default": true,
      "livemode": false,
      "payment": { "payment_intent": "pi_3UoeZsRrtpjlwLuH0LpYMsAs", "type": "payment_intent" },
      "status": "paid",
      "status_transitions": { "canceled_at": null, "paid_at": 1800516620 }
    }
  ],
  "has_more": false
}
```

→ The restricted key resolves invoice → PaymentIntent (`pi_3UoeZsRrtpjlwLuH0LpYMsAs`) with Invoices Read alone. D3 option (a) viable.

## Round 2 (after Coupons Write + Charges/Refunds Write added to rk_test_…JPVL)

### E-S7 re-run — probes now hit validation, proving the technique both ways

- E-S7.1 `POST /v1/coupons` `{percent_off: 0}` → **[REDACTED_CVV_CVC_3]** `invalid_request_error`: "This value must be greater than or equal to 0.01" (`param: percent_off`). Nothing created.
- E-S7.2 `POST /v1/refunds` `{payment_intent: pi_3UofbURrtpjlwLuH1TfCac3p}` → **[REDACTED_CVV_CVC_3]** `charge_already_refunded`: "Charge ch_3UofbURrtpjlwLuH1V8qPzuV has already been refunded." Nothing created.

## Stripe — discounts.http (run with STRIPE_RESTRICTED_KEY; planPrice = price_1UodwHRrtpjlwLuHwNN6sNgV)

### E-S5.1 `POST /v1/coupons` 20% once

**200** — `id: PJgL0aEj`, `percent_off: 20`, `duration: once`, `metadata.folio_kind: discount`.

### E-S5.2 `POST /v1/coupons` 20% repeating ×3

**200** — `id: svoPE4T5`, `duration: repeating`, `duration_in_months: 3`.

### E-S5.3 One-time session ₹500 + coupon PJgL0aEj

**200** — `id: cs_test_a0vxlxlqNHL2VrrfO1yc8lAnwwRQQJp9MaBXb67luIrfbaXIkcC5QijuV7`, `amount_subtotal: 50000`, `amount_total: 40000`, `total_details.amount_discount: 10000`, `discounts: [{coupon: PJgL0aEj}]`.
checkout url (awaiting payment): `https://checkout.stripe.com/g/pay/cs_test_a0vxlxlqNHL2VrrfO1yc8lAnwwRQQJp9MaBXb67luIrfbaXIkcC5QijuV7#fidnandhYHdWcXxpYCc%2FJ2FgY2RwaXEnKSdicyc%2FNiknZHVsTmB8Jz8ndW5acWB2cVowNFBvbFBCV3dxdW9pcklwTVR2ZG9HYUpxfHBpaWFdSHRJU0JdS059U3A3ZGZMaVdzbVVAak49UmtJTnFATzNiSl1rRD1gdV1Icl1oVWxOc31iVXd2fTZOVTU1TlNCPDV0dkwnKSdjd2poVmB3c2B3Jz9xd3BgKSdnZGZuYndqcGthRmppancnPycmY2NjY2NjJyknaWR8anBxUXx1YCc%2FJ3Zsa2JpYFpscWBoJ3gl`

### E-S5.4 Subscription session + coupon svoPE4T5

**200** — `id: cs_test_a0RajJsPdMvVsGnSsu16iCKihnxMuVqvKkXGlyBSQm8Y6kFC8bol99jMee`, `amount_subtotal: 10000`, `amount_total: 8000`, `discounts: [{coupon: svoPE4T5}]` (₹100 monthly plan → ₹80 first invoice).
checkout url (awaiting payment): `https://checkout.stripe.com/g/pay/cs_test_a0RajJsPdMvVsGnSsu16iCKihnxMuVqvKkXGlyBSQm8Y6kFC8bol99jMee#fidnandhYHdWcXxpYCc%2FJ2FgY2RwaXEnKSdicyc%2FNiknZHVsTmB8Jz8ndW5acWB2cVowNFBvbFBCV3dxdW9pcklwTVR2ZG9HYUpxfHBpaWFdSHRJU0JdS059U3A3ZGZMaVdzbVVAak49UmtJTnFATzNiSl1rRD1gdV1Icl1oVWxOc31iVXd2fTZOVTU1TlNCPDV0dkwnKSdjd2poVmB3c2B3Jz9xd3BgKSdnZGZuYndqcGthRmppancnPycmY2NjY2NjJyknaWR8anBxUXx1YCc%2FJ3Zsa2JpYFpscWBoJ3gl`

### E-S5.5 Two coupons in one session

**400** — `invalid_request_error`: "Array discounts exceeded maximum 1 allowed elements." (`param: discounts`) — Checkout allows exactly one discount.

### E-S5.6 `DELETE /v1/coupons/PJgL0aEj`, then re-run E-S5.3

Delete → **200** `{deleted: true}`. Re-run → **400** `resource_missing`: "No such coupon: 'PJgL0aEj'" — exactly what Folio sees if a coupon is deleted under it.

### E-S6 `POST /v1/coupons` (permission now present — differs from round 1)

**200** — created `XMHMIsnf` (10% once); cleaned up with `DELETE` → **200** `{deleted: true}`. The [REDACTED_CVV_CVC_2] `more_permissions_required` shape from the permissionless key is recorded below.

### E-S6 `POST /v1/coupons` with the creator key (no Coupons permission)

**403**

```json
{
  "error": {
    "code": "more_permissions_required",
    "message": "Permission denied. The provided key 'rk_test_...JPVL' does not have the required permissions for this endpoint on account 'acct_1UjiUGRrtpjlwLuH'. Enabling Coupons Write ('coupon_write') permissions on this key would allow this request to continue. ...",
    "type": "invalid_request_error"
  }
}
```

→ The 403 names `coupon_write` by machine-readable permission — good wording source for the D2 key check.

## Dodo — discounts.http

Product ids resolved via `GET /products` (env had no `DODO_TEST_*`): one-time `pdt_0Ns7h8AXpvtbLFrppiyDz` ("AI credits (lab)", USD), subscription `pdt_0NtI2AHVr7Ny01tFJmSv5` ("Pro Monthly", USD monthly).

### E-P1.1 `POST /discounts` `{type: percentage, amount: 20, code: FOLIOEP1A}`

**200** — `discount_id: dsc_0NuU8ZtHHwAP7KlBcW9Z9`, `amount: 20` echoed back (API does not normalize → can't tell percent vs bps from the response; needs the dashboard check the file asks for).

### E-P1.2 `POST /discounts` `{type: percentage, amount: 2000, code: FOLIOEP1B}`

**200** — `discount_id: dsc_0NuU8Zv2rZAGRfFJ2KBqs`, `amount: 2000` echoed.

Chosen for E-P2.1: `dsc_0NuU8Zv2rZAGRfFJ2KBqs` / code `FOLIOEP1B` (assumes basis points = 20%; if the dashboard shows 2000%, swap to FOLIOEP1A).

### E-P1.3 `POST /discounts` `{code: "folio-seventeen-1"}` — lowercase, 17 chars

**200** — created `dsc_0NuU8mCeoFvLWYaUY1jK9`. Two surprises vs the file's "expect 4xx": **17 chars was accepted** (no ≤16 limit enforced), and **Dodo upper-cased the code** to `FOLIO-SEVENTEEN-1`. Codes are case-insensitive on write.

### E-P1.4 `POST /discounts` `{code: FOLIOEP1C, subscription_cycles: 3}`

**200** — `discount_id: dsc_0NuU8mEOpqdithOKYryUr`, `subscription_cycles: 3`.

### E-P2.1 `POST /checkouts` one-time + `discount_codes: ["FOLIOEP1B"]`, `allow_discount_code: false`

**200** — `session_id: cks_0NuU8mGuStYoGODrXjLd5`
checkout_url: `https://test.checkout.dodopayments.com/session/cks_0NuU8mGuStYoGODrXjLd5` — awaiting payment.

### E-P2.2 `POST /checkouts` subscription + `discount_codes: ["FOLIOEP1C"]`

**200** — `session_id: cks_0NuU8mJW6yHNo1ixsyfBU`
checkout_url: `https://test.checkout.dodopayments.com/session/cks_0NuU8mJW6yHNo1ixsyfBU` — awaiting payment.

### E-P2.3 `POST /checkouts` with `discount_codes: ["NOSUCHCODE"]`

**404** — `{ "code": "NOT_FOUND", "message": "Discount code 'NOSUCHCODE' doesn't exist" }` — clean error shape for the Folio surface.

### E-P3 `DELETE /discounts/dsc_0NuU8Zv2rZAGRfFJ2KBqs` (FOLIOEP1B)

**204** (empty body). Follow-up `GET /subscriptions?email=e-p2@test.com`: the E-P2.2 checkout **was paid** — `sub_0NuU9whuofbEogY3RQTxG` is `active`, `recurring_pre_tax_amount: 998` USD, and `discounts: [{discount_id: dsc_0NuU8mEOpqdithOKYryUr, discount_cycles_remaining: 2}]` — FOLIOEP1C (3 cycles, one consumed). The deleted FOLIOEP1B was never attached to this subscription; subscription discounts live on the subscription object independently of the discount record.

### E-P4 `POST /discounts` `{type: percentage, amount: 1000, code: FOLIOEP4}` + one-time checkout

**200** — `discount_id: dsc_0NuUeRyqXwRYm25fRHTYk`.
Checkout → **200** `session_id: cks_0NuUeS1D9IIz2QTvaRwqk`, url (awaiting payment): `https://test.checkout.dodopayments.com/session/cks_0NuUeS1D9IIz2QTvaRwqk`

### E-P4 re-run — `type: "flat"` (the file's actual intent)

`POST /discounts {type:"flat", amount:100, code:"FOLIOEP5"}` → **422** `DISCOUNT_CURRENCY_OPTION_INVALID`: "A flat discount requires at least one currency option." The plain body does **not** work — flat discounts must name a currency row.

Correct shape (from the OpenAPI spec + retries — `max_amount_possible` is the field, not `amount`, inside each option):

```json
{ "type": "flat", "amount": 100, "code": "FOLIOEP5",
  "currency_options": [ { "currency": "USD", "is_default": true, "max_amount_possible": 100 } ] }
```

→ **200** `discount_id: dsc_0NuUgzxeEuyNdroL8olgl`, `currency_options: [{currency:"USD", max_amount_possible:100, minimum_subtotal:0, is_default:true}]`.
`max_amount_possible` is in **subunits of the named currency** (100 = $1.00 USD). `is_default: true` makes this row convert to currencies that have no row (e.g. an INR-paying buyer on a USD product under Adaptive Currency). Other shapes tried: `amount`, `amount_minor`, `discount_amount`, `value` inside options, `currency_options` as a map — all 422.

Checkout with `FOLIOEP5` → **200** `session_id: cks_0NuUh2T1G3dod1C0uIX2y`, url (awaiting payment): `https://test.checkout.dodopayments.com/session/cks_0NuUh2T1G3dod1C0uIX2y`

### E-P2 payment details (both checkouts paid)

**E-P2.1** (`cks_0NuU8mGuStYoGODrXjLd5` → `pay_0NuU9BbcQw9wgnhgkg0Qj`, succeeded):
`total_amount: 45345` INR · `tax: 6651` · `settlement_amount: 472` USD cents · `settlement_tax: 72` · `discount_id: "dsc_0NuU8Zv2rZAGRfFJ2KBqs"` (FOLIOEP1B) · `discounts: []` (empty array — the applied discount appears **only** via `discount_id`, not in `discounts`).

**E-P2.2** (`cks_0NuU8mJW6yHNo1ixsyfBU` → `pay_0NuU9sSx20QNWrwXdiA2d`, succeeded):
`total_amount: 113136` INR · `tax: 17258` · `settlement_amount: 1178` USD cents · `settlement_tax: 180` · `subscription_id: sub_0NuU9whuofbEogY3RQTxG` · `discounts: [{discount_id: dsc_0NuU8mEOpqdithOKYryUr, code: FOLIOEP1C, amount: 20, subscription_cycles: 3, times_used: 1, cycles_remaining: null}]` — subscription payments embed the full discount object; `cycles_remaining` is null here but the subscription object reports `discount_cycles_remaining: 2`.

**`amount` semantics — basis points confirmed:** FOLIOEP1C (`amount: 20`) → subscription `recurring_pre_tax_amount: 998` on a $10.00 plan = **0.2% = 20 bps**. FOLIOEP1B (`amount: 2000`) → ~20% off the PPP-priced one-time ($4.72 settled on ~$5.90). So `amount` is **basis points**: `2000` = 20%. (Round 1's assumption for E-P2.1 was right.)
