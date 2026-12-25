# Dodo Payments — Experiment Results (pass 1 → 1.12)

**Collected:** 2026-11-14 · **Base URL:** https://test.dodopayments.com (test mode)
**Method:** read-only re-fetch of the objects created by the human's `.http` runs (GET only, plus the three permitted writes: E1.2, E1.3, E4).

## Identified objects

| Role | ID | Note |
|---|---|---|
| One-time payment | `pay_0NrvX5tt9Z6QG8rxYoeFa` | metadata.folio_ref `fo:00000000-0000-4000-8000-000000000001`, status succeeded |
| One-time checkout session | `cks_0NrvWo1OSCiyOztAdOj9L` | payment.checkout_session_id |
| Subscription | `sub_0NrvYJBrzEl8FoPng7PGY` | folio_ref `fs:00000000-0000-4000-8000-000000000003`, product "Premium Monthly (lab)" |
| Subscription first payment | `pay_0NrvYJBjfHoa9sxMJbatV` | subscription_id set |
| "AI credits (lab)" product | `pdt_0NrvW9aq41f2b90puUx9w` | product_cart of the paid payment |
| "Premium Monthly (lab)" product | `pdt_0NrvY021eX3bmb0MVSH5M` | |
| Webhook endpoint | `ep_3M63RTDYK0YRxpQGKQDvODA6hhS` | url ends `/api/webhooks/platform/dodo` |

## 1. Answers

| Experiment | Question | Answer | Evidence |
|---|---|---|---|
| E1.2 | Bad key response | HTTP 401, `{"error":"Unauthorized"}` | GET /products?page_size=1 with invalid Bearer |
| E1.3 | Test key against live URL | HTTP 401, `{"error":"Unauthorized","message":"This API key is a test mode key. This environment accepts only live mode keys."}` — wrong mode **is** detectable from the message | GET https://live.dodopayments.com/products?page_size=1 |
| E2 | Payment status | `succeeded` | GET /payments/pay_0NrvX5tt9Z6QG8rxYoeFa → `status` |
| E2 | total_amount | `72249` (charged in INR, localized currency — not the 737 USD cents) | `total_amount` |
| E2 | tax | `0` | `tax` |
| E2 | currency | `INR` | `currency` |
| E2 | settlement_amount | `737` — the requested amount, in settlement currency | `settlement_amount` |
| E2 | settlement_currency | `USD` | `settlement_currency` |
| E2 | checkout_session_id present? | Yes: `cks_0NrvWo1OSCiyOztAdOj9L` (= E2.2 session) | `checkout_session_id` |
| E2 | metadata.folio_ref? | Yes: `fo:00000000-0000-4000-8000-000000000001` (session metadata lands on the payment) | `metadata.folio_ref` |
| E2 | subscription_id null? | Yes, `null` | `subscription_id` |
| E2.3 | Does GET /checkouts/{id} return payment_id? | Yes: `payment_id: pay_0NrvX5tt9Z6QG8rxYoeFa`, `payment_status: succeeded` | GET /checkouts/cks_0NrvWo1OSCiyOztAdOj9L |
| E4 | PWYW amount 50 < price 100: accepted/clamped/rejected? | **Rejected**: HTTP 422 `{"code":"REQUEST_AMOUNT_BELOW_MINIMUM","message":"Amount cannot be less than minimum amount specified for the product"}` | POST /checkouts |
| E4.2 | Does the product list item include metadata.folio_sku? | Yes — `metadata: {"folio_sku":"ai_credits","folio_currency":"USD"}` on list items | GET /products?page_size=100 |
| E4.2 | Which price fields are visible for the PWYW product? | `price_detail`: type `one_time_price`, price `100`, currency `USD`, tax_inclusive `false`, discount `0`, discount_bps `0`, purchasing_power_parity `false`, pay_what_you_want `true`, suggested_price `500` | `price_detail` on list item |
| E5 | Subscription status | `cancelled` | GET /subscriptions/sub_0NrvYJBrzEl8FoPng7PGY → `status` |
| E5 | metadata.folio_ref on subscription? | Yes: `fs:00000000-0000-4000-8000-000000000003` (session metadata inherited) | `metadata.folio_ref` |
| E5 | previous_billing_date | `2026-11-14T11:47:01.889573Z` | `previous_billing_date` |
| E5 | next_billing_date | `2026-12-14T11:47:14.805837Z` (still populated even though cancelled) | `next_billing_date` |
| E5 | recurring_pre_tax_amount | `1000` | `recurring_pre_tax_amount` |
| E5 | currency | `USD` | `currency` |
| E5 | cancel_at_next_billing_date | `false` (ended up immediate-cancelled via E7.2) | `cancel_at_next_billing_date` |
| E5 | cancelled_at | `2026-11-14T11:49:45.131682Z` | `cancelled_at` |
| E5 | Sub first payment: subscription_id | `sub_0NrvYJBrzEl8FoPng7PGY` | GET /payments/pay_0NrvYJBjfHoa9sxMJbatV → `subscription_id` |
| E5 | Sub first payment: metadata.folio_ref? | Yes: `fs:00000000-0000-4000-8000-000000000003` | `metadata.folio_ref` |
| E5 | Sub first payment: total_amount / tax / currency | `1000` / `0` / `USD` (charged in USD, not localized) | `total_amount`, `tax`, `currency` |
| E5 | Is `?subscription_id=` filter on /payments supported? | Yes — HTTP 200, returns exactly the one subscription payment | GET /payments?subscription_id=sub_0NrvYJBrzEl8FoPng7PGY |
| E5.1 | `payment_frequency_interval` casing sent vs returned | Sent `"Month"`, returned `"Month"` — PascalCase accepted and echoed back in `price_detail.payment_frequency_interval` and on the subscription | GET /products, GET /subscriptions |
| E7 | Is the subscription cancelled? | Yes — status `cancelled`, `cancelled_at` set, `cancelled_by.actor_type: api_key`, `cancel_at_next_billing_date: false` | GET /subscriptions/sub_0NrvYJBrzEl8FoPng7PGY |
| E7 | Was the product archived and unarchived? | Yes — `GET /products?archived=true` returns `{"items":[]}` and "Premium Monthly (lab)" is in the active list, so E7.4 unarchive succeeded | GET /products?page_size=100&archived=true |
| E8 | Webhook url | `https://payments-lab-blue.vercel.app/api/webhooks/platform/dodo` | GET /webhooks → data[0].url |
| E8 | disabled | `false` (re-enabled by E8.5) | `disabled` |
| E8 | filter_types | `null` on the list item — note: E8.2 created it with a 9-event filter list, but the GET returns `null` (filters not echoed back / possibly not persisted — needs a GET /webhooks/{id} in pass 2 to confirm) | `filter_types` |
| E8 | Response top-level keys | `data`, `done`, `iterator`, `prev_iterator` | GET /webhooks?limit=50 |
| E8.3 | Secret starts with `whsec_`? | **true** | GET /webhooks/ep_3M63RTDYK0YRxpQGKQDvODA6hhS/secret (value not recorded) |

## 2. Raw responses

### GET /products?page_size=1 (bad key) — E1.2 → HTTP 401
```json
{"error": "Unauthorized"}
```

### GET https://live.dodopayments.com/products?page_size=1 (test key) — E1.3 → HTTP 401
```json
{"error":"Unauthorized","message":"This API key is a test mode key. This environment accepts only live mode keys."}
```

### GET /payments/pay_0NrvX5tt9Z6QG8rxYoeFa — E2 → HTTP 200
```json
{"payment_id":"pay_0NrvX5tt9Z6QG8rxYoeFa","business_id":"bus_0Nqz4I3DJGoQLMPwggvYw","status":"succeeded","total_amount":72249,"currency":"INR","payment_method":"card","payment_method_type":"credit","payment_method_id":"pm_A5IBLWV4WcFl0Jy068XF","is_update_payment_method":false,"created_at":"2026-11-14T11:40:38.727103Z","updated_at":null,"disputes":[],"refunds":[],"refund_status":null,"customer":{"customer_id":"cus_0NrvX5tqtlcpTYSNh9X3U","name":"Lab Creator","email":"creator@lab.test","phone_number":"+917795242406","metadata":{}},"subscription_id":null,"is_multi_subscription":false,"subscription_ids":[],"charge_type":null,"includes_usage":false,"service_periods":[],"product_cart":[{"product_id":"pdt_0NrvW9aq41f2b90puUx9w","quantity":1}],"payment_link":"https://test.checkout.dodopayments.com/RxtqaTMJ","tax":0,"metadata":{"sku":"ai_credits","folio_ref":"fo:00000000-0000-4000-8000-000000000001"},"error_message":null,"error_code":null,"discount_id":null,"discounts":null,"settlement_amount":737,"settlement_tax":0,"settlement_currency":"USD","billing":{"country":"US","state":"Karnataka","city":"Bangalore","street":"Godrej Eternity- L3-103, HV Road, Kanakpura Road, Mallasandra","zipcode":"19901"},"card_last_four":"4242","card_issuing_country":"GB","card_type":"credit","card_network":"visa","card_exp_month":"06","card_exp_year":"2032","three_ds_status":null,"three_ds_flow":null,"three_ds_version":null,"card_holder_name":null,"brand_id":"bus_0Nqz4I3DJGoQLMPwggvYw","digital_products_delivered":false,"checkout_session_id":"cks_0NrvWo1OSCiyOztAdOj9L","invoice_id":"inv_0NrvX5tt9Z6QG8s1JYExG","invoice_url":"https://test.dodopayments.com/invoices/payments/pay_0NrvX5tt9Z6QG8s1JYExG","custom_field_responses":null,"retry_attempt":0,"payment_provider":"dodo"}
```

### GET /checkouts/cks_0NrvWo1OSCiyOztAdOj9L — E2.3 → HTTP 200
```json
{"id":"cks_0NrvWo1OSCiyOztAdOj9L","payment_id":"pay_0NrvX5tt9Z6QG8rxYoeFa","payment_status":"succeeded","customer_name":"Lab Creator","customer_email":"creator@lab.test","created_at":"2026-11-14T11:39:07.867007Z"}
```

### POST /checkouts (amount 50 on pdt_0NrvW9aq41f2b90puUx9w) — E4 → HTTP 422
```json
{"code":"REQUEST_AMOUNT_BELOW_MINIMUM","message":"Amount cannot be less than minimum amount specified for the product"}
```

### GET /products?page_size=100 — E4.2 / E5.1 → HTTP 200
```json
{"items":[
  {"product_id":"pdt_0NrvY021eX3bmb0MVSH5M","business_id":"bus_0Nqz4I3DJGoQLMPwggvYw","name":"Premium Monthly (lab)","description":"","image":null,"created_at":"2026-11-14T11:45:24.443198Z","updated_at":"2026-11-14T11:45:24.443198Z","is_recurring":true,"tax_category":"saas","price":1000,"currency":"USD","tax_inclusive":false,"price_detail":{"type":"recurring_price","price":1000,"currency":"USD","tax_inclusive":false,"discount":0,"discount_bps":0,"purchasing_power_parity":false,"payment_frequency_count":1,"payment_frequency_interval":"Month","subscription_period_count":10,"subscription_period_interval":"Year","trial_period_days":0,"trial_amount":null,"trial_apply_discounts":false,"trial_type":"none","trial_payment_method_optional":false,"zero_amount_payment_method_optional":false},"metadata":{},"entitlements":[],"pricing_mode":null},
  {"product_id":"pdt_0NrvXc9MdUMLIliiOFXIx","business_id":"bus_0Nqz4I3DJGoQLMPwggvYw","name":"AI credits (lab)","description":"","image":null,"created_at":"2026-11-14T11:43:22.928089Z","updated_at":"2026-11-14T11:43:22.928089Z","is_recurring":false,"tax_category":"saas","price":100,"currency":"USD","tax_inclusive":false,"price_detail":{"type":"one_time_price","price":100,"currency":"USD","tax_inclusive":false,"discount":0,"discount_bps":0,"purchasing_power_parity":false,"pay_what_you_want":true,"suggested_price":500},"metadata":{"folio_sku":"ai_credits","folio_currency":"USD"},"entitlements":[],"pricing_mode":null},
  {"product_id":"pdt_0NrvW9aq41f2b90puUx9w","business_id":"bus_0Nqz4I3DJGoQLMPwggvYw","name":"AI credits (lab)","description":"","image":null,"created_at":"2026-11-14T11:35:42.155088Z","updated_at":"2026-11-14T11:35:42.155088Z","is_recurring":false,"tax_category":"saas","price":100,"currency":"USD","tax_inclusive":false,"price_detail":{"type":"one_time_price","price":100,"currency":"USD","tax_inclusive":false,"discount":0,"discount_bps":0,"purchasing_power_parity":false,"pay_what_you_want":true,"suggested_price":500},"metadata":{"folio_sku":"ai_credits","folio_currency":"USD"},"entitlements":[],"pricing_mode":null}
]}
```

### GET /products?page_size=100&archived=true — E7 → HTTP 200
```json
{"items":[]}
```

### GET /subscriptions/sub_0NrvYJBrzEl8FoPng7PGY — E5 → HTTP 200
```json
{"subscription_id":"sub_0NrvYJBrzEl8FoPng7PGY","recurring_pre_tax_amount":1000,"tax_inclusive":false,"currency":"USD","status":"cancelled","created_at":"2026-11-14T11:47:01.889101Z","expires_at":"2036-11-14T11:47:14.805837Z","product_id":"pdt_0NrvY021eX3bmb0MVSH5M","quantity":1,"trial_period_days":0,"trial_amount":null,"subscription_period_interval":"Year","payment_frequency_interval":"Month","subscription_period_count":10,"payment_frequency_count":1,"next_billing_date":"2026-12-14T11:47:14.805837Z","previous_billing_date":"2026-11-14T11:47:01.889573Z","customer":{"customer_id":"cus_0NrvX5tqtlcpTYSNh9X3U","name":"Lab Creator","email":"creator@lab.test","phone_number":"+917795242406","metadata":{}},"tax_id":null,"customer_business_name":null,"metadata":{"folio_ref":"fs:00000000-0000-4000-8000-000000000003"},"discount_id":null,"discount_cycles_remaining":null,"discounts":null,"cancelled_at":"2026-11-14T11:49:45.131682Z","paused_at":null,"cancel_at_next_billing_date":false,"cancellation_feedback":null,"cancellation_comment":null,"cancelled_by":{"actor_type":"api_key","name":null,"email":null},"billing":{"country":"US","state":"Karnataka","city":"Bangalore","street":"Godrej Eternity- L3-103, HV Road, Kanakpura Road, Mallasandra","zipcode":"19901"},"on_demand":false,"addons":[],"meters":[],"payment_method_id":"pm_YvKlZMXDHIDcsTGw9qwZ","has_payment_method":true,"custom_field_responses":null,"credit_entitlement_cart":[],"meter_credit_entitlement_cart":[],"scheduled_change":null,"brand_id":"bus_0Nqz4I3DJGoQLMPwggvYw","billing_mode":"normal","collection_method":null,"payment_terms_days":null}
```

### GET /payments/pay_0NrvYJBjfHoa9sxMJbatV — E5 → HTTP 200
```json
{"payment_id":"pay_0NrvYJBjfHoa9sxMJbatV","business_id":"bus_0Nqz4I3DJGoQLMPwggvYw","status":"succeeded","total_amount":1000,"currency":"USD","payment_method":"card","payment_method_type":"credit","payment_method_id":"pm_YvKlZMXDHIDcsTGw9qwZ","is_update_payment_method":false,"created_at":"2026-11-14T11:47:01.889573Z","updated_at":null,"disputes":[],"refunds":[],"refund_status":null,"customer":{"customer_id":"cus_0NrvX5tqtlcpTYSNh9X3U","name":"Lab Creator","email":"creator@lab.test","phone_number":"+917795242406","metadata":{}},"subscription_id":"sub_0NrvYJBrzEl8FoPng7PGY","is_multi_subscription":false,"subscription_ids":["sub_0NrvYJBrzEl8FoPng7PGY"],"charge_type":"new","includes_usage":false,"service_periods":[{"subscription_id":"sub_0NrvYJBrzEl8FoPng7PGY","starts_at":"2026-11-14T11:47:01.889573Z","ends_at":"2026-12-14T11:47:14.805837Z","proration_factor":"1"}],"product_cart":null,"payment_link":"https://test.checkout.dodopayments.com/elXp7IHY","tax":0,"metadata":{"folio_ref":"fs:00000000-0000-4000-8000-000000000003"},"error_message":null,"error_code":null,"discount_id":null,"discounts":null,"settlement_amount":1000,"settlement_tax":0,"settlement_currency":"USD","billing":{"country":"US","state":"Karnataka","city":"Bangalore","street":"Godrej Eternity- L3-103, HV Road, Kanakpura Road, Mallasandra","zipcode":"19901"},"card_last_four":"4242","card_issuing_country":"GB","card_type":"credit","card_network":"visa","card_exp_month":"06","card_exp_year":"2032","three_ds_status":null,"three_ds_flow":null,"three_ds_version":null,"card_holder_name":null,"brand_id":"bus_0Nqz4I3DJGoQLMPwggvYw","digital_products_delivered":false,"checkout_session_id":"cks_0NrvYF7yt72jRQAqou4T4","invoice_id":"inv_0NrvYJBjfHoa9sxMJbatV","invoice_url":"https://test.dodopayments.com/invoices/payments/pay_0NrvYJBjfHoa9sxMJbatV","custom_field_responses":null,"retry_attempt":0,"payment_provider":"dodo"}
```

### GET /payments?subscription_id=sub_0NrvYJBrzEl8FoPng7PGY — E5 → HTTP 200
```json
{"items":[{"payment_id":"pay_0NrvYJBjfHoa9sxMJbatV","status":"succeeded","total_amount":1000,"currency":"USD","payment_method":"card","payment_method_type":"credit","customer":{"customer_id":"cus_0NrvX5tqtlcpTYSNh9X3U","name":"Lab Creator","email":"creator@lab.test","phone_number":"+917795242406","metadata":{}},"created_at":"2026-11-14T11:47:01.889573Z","subscription_id":"sub_0NrvYJBrzEl8FoPng7PGY","is_multi_subscription":false,"subscription_ids":["sub_0NrvYJBrzEl8FoPng7PGY"],"charge_type":"new","includes_usage":false,"service_periods":[{"subscription_id":"sub_0NrvYJBrzEl8FoPng7PGY","starts_at":"2026-11-14T11:47:01.889573Z","ends_at":"2026-12-14T11:47:14.805837Z","proration_factor":"1"}],"brand_id":"bus_0Nqz4I3DJGoQLMPwggvYw","digital_products_delivered":false,"has_license_key":false,"metadata":{"folio_ref":"fs:00000000-0000-4000-8000-000000000003"},"refund_status":null,"dispute_status":null,"invoice_id":"inv_0NrvYJBjfHoa9sxTqxujH","invoice_url":"https://test.dodopayments.com/invoices/payments/pay_0NrvYJBjfHoa9sxMJbatV","card_last_four":"4242","card_network":"visa","card_type":"credit","card_exp_month":"06","card_exp_year":"2032","three_ds_status":null,"three_ds_flow":null,"three_ds_version":null,"payment_provider":"dodo","checkout_session_id":"cks_0NrvYF7yt72jRQAqou4T4","retry_attempt":0}]}
```

### GET /webhooks?limit=50 — E8 → HTTP 200
```json
{"data":[{"description":"Payments Lab — platform","disabled":false,"filter_types":null,"id":"ep_3M63RTDYK0YRxpQGKQDvODA6hhS","metadata":{},"rate_limit":null,"created_at":"2026-11-14T11:53:01.376593Z","updated_at":"2026-11-14T11:53:27.949906Z","url":"https://payments-lab-blue.vercel.app/api/webhooks/platform/dodo"}],"done":true,"iterator":"ep_3M63RTDYK0YRxpQGKQDvODA6hhS","prev_iterator":"-ep_3M63RTDYK0YRxpQGKQDvODA6hhS"}
```

### GET /webhooks/ep_3M63RTDYK0YRxpQGKQDvODA6hhS/secret — E8.3 → HTTP 200
```json
{"secret":"[REDACTED — starts with whsec_: true]"}
```

## 3. Could not determine

- **E9** (webhook payload bodies, `webhook-id` on replay) — requires dashboard logs, not the API; out of scope for this pass.
- **E8 `filter_types` persistence** — the endpoint was created with a 9-event `filter_types` list, but `GET /webhooks` returns `filter_types: null`. A single-endpoint GET (`/webhooks/{id}`) may or may not show them; not confirmed here.
- **Which of the two "AI credits (lab)" products is "the" product** — two identical products exist (`pdt_0NrvW9aq41f2b90puUx9w` created 11:35, `pdt_0NrvXc9MdUMLIliiOFXIx` created 11:43, same name/metadata). The paid checkout used `pdt_0NrvW9aq41f2b90puUx9w` (per `product_cart`); E4 was run against that same id. The duplicate is presumably a re-run of E2.1.
- **Failed duplicate attempts** — `pay_0NrvXnAZ9INKcttwlsI64` (USD 737, failed) and `pay_0NrvY7C01UmGUE5xw4sCx` / `sub_0NrvY7CTSWy1I2LeQCvMV` (INR 98030, failed) share the same folio_refs; these appear to be earlier declined-card attempts from the same sessions. E2/E5 answers above use the succeeded objects.
- **E7.1 vs E7.2 distinction** — only the final state is visible: `cancel_at_next_billing_date: false`, `cancelled_at` set → the immediate cancel (E7.2) is what took effect.
