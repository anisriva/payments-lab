# Stripe experiments — results

**Run:** 2026-12-06 · **API version:** 2026-11-18.endive · **Key type:** rk_test

File fix applied before E4/E5: the `@returnUrl` variables in `checkout-one-time.http` and `checkout-subscription.http` contained raw `&` inside the URL, which split the form-encoded body into bogus `back`/`provider` params (first E4.1 run → 400 `parameter_unknown`). The inner `&`/`=` were percent-encoded (`%26`/`%3D`) in both files and the requests re-run. Sections below show the corrected, successful requests.

### E1.1 — Valid restricted key → 200 list

- Request: `GET /v1/webhook_endpoints?limit=1`
- Expected: 200 `{ "object": "list", "data": [...], "has_more": ... }`
- Status: 200
- Response:
```json
{
  "object": "list",
  "data": [],
  "has_more": false,
  "url": "/v1/webhook_endpoints"
}
```

### E1.2 — Malformed key → 401

- Request: `GET /v1/webhook_endpoints?limit=1`
- Expected: 401, error.type "invalid_request_error", message "Invalid API Key provided…"
- Status: 401
- Response:
```json
{
  "error": {
    "message": "Invalid API Key provided: rk_test_*******************0000",
    "type": "invalid_request_error"
  }
}
```

### E1.3 — Expired key → 401 "authentication error"

- Request: `GET /v1/webhook_endpoints?limit=1`
- Expected: 401 "authentication error" per docs
- Status: SKIPPED — STRIPE_EXPIRED_KEY not set

### E1.4 — Key WITHOUT Webhook Endpoints permission → 403

- Request: `GET /v1/webhook_endpoints?limit=1`
- Expected: 403 with a message naming the permission
- Status: SKIPPED — STRIPE_RAK_NO_WEBHOOKS not set

### E2.1 — Webhook endpoints — create (Webhook Endpoints: Write). Expect 200 with "secret": "whsec_…" — DON'T paste the secret.

- Request: `POST /v1/webhook_endpoints — `url=https://example.com/folio-stripe-e2&enabled_events[]=checkout.session.completed&api_version=2026-11-18.endive&description=Folio%20E2%20(delete%20me)``
- Expected: 200 with "secret": "whsec_…" (secret present: yes)
- Status: 200
- Response:
```json
{
  "id": "we_1Ujj8VRrtpjlwLuHt5FoBVYD",
  "object": "webhook_endpoint",
  "api_version": "2026-11-18.endive",
  "application": null,
  "created": 1796577727,
  "description": "Folio E2 (delete me)",
  "enabled_events": [
    "checkout.session.completed"
  ],
  "livemode": false,
  "metadata": {},
  "secret": "whsec_[REDACTED]",
  "status": "enabled",
  "url": "https://example.com/folio-stripe-e2"
}
```

### E2.2 — Webhook endpoints — delete (Write)

- Request: `DELETE /v1/webhook_endpoints/we_1Ujj8VRrtpjlwLuHt5FoBVYD`
- Expected: 200 { "deleted": true }
- Status: 200
- Response:
```json
{
  "id": "we_1Ujj8VRrtpjlwLuHt5FoBVYD",
  "object": "webhook_endpoint",
  "deleted": true
}
```

### E2.3 — Price + product in one call

- Request: `POST /v1/prices — `currency=usd&unit_amount=500&recurring[interval]=month&product_data[name]=Folio%20E2%20plan``
- Expected: 200 "id": "price_…"
- Status: 200
- Response:
```json
{
  "id": "price_1Ujj8XRrtpjlwLuHZOqJTFmn",
  "object": "price",
  "active": true,
  "billing_scheme": "per_unit",
  "created": 1796577729,
  "currency": "usd",
  "custom_unit_amount": null,
  "livemode": false,
  "lookup_key": null,
  "metadata": {},
  "nickname": null,
  "product": "prod_VlFdJBBJEv8CU9",
  "recurring": {
    "interval": "month",
    "interval_count": 1,
    "meter": null,
    "trial_period_days": null,
    "usage_type": "licensed"
  },
  "tax_behavior": "unspecified",
  "tiers_mode": null,
  "transform_quantity": null,
  "type": "recurring",
  "unit_amount": 500,
  "unit_amount_decimal": "500"
}
```

### E2.4 — Checkout session (Checkout Sessions: Write)

- Request: `POST /v1/checkout/sessions — `mode=subscription&line_items[0][price]=price_1Ujj8XRrtpjlwLuHZOqJTFmn&line_items[0][quantity]=1&success_url=https://example.com/ok&cancel_url=https://example.com/cancel``
- Expected: 200 with "url". 403 here = Checkout needs more (e.g. Customers)
- Status: 200
- Response:
```json
{
  "id": "cs_test_a0lBhLJE0OMXrRsI3cnWbR1APTzvoEKA0kXPWy80BL0TTOt5yYPWkbEMEg",
  "object": "checkout.session",
  "adaptive_pricing": {
    "enabled": true
  },
  "after_expiration": null,
  "allow_promotion_codes": null,
  "allowed_payment_method_types": null,
  "amount_subtotal": 500,
  "amount_total": 500,
  "automatic_tax": {
    "address_collection_precision": null,
    "enabled": false,
    "liability": null,
    "provider": null,
    "status": null
  },
  "billing_address_collection": null,
  "branding_settings": {
    "background_color": "#ffffff",
    "border_style": "rounded",
    "button_color": "#0074d4",
    "display_name": "",
    "font_family": "default",
    "icon": null,
    "logo": null
  },
  "cancel_url": "https://example.com/cancel",
  "client_reference_id": null,
  "client_secret": null,
  "collected_information": null,
  "consent": null,
  "consent_collection": null,
  "created": 1796577744,
  "currency": "usd",
  "currency_conversion": null,
  "custom_fields": [],
  "custom_text": {
    "after_submit": null,
    "shipping_address": null,
    "submit": null,
    "terms_of_service_acceptance": null
  },
  "customer": null,
  "customer_account": null,
  "customer_creation": "always",
  "customer_details": null,
  "customer_email": null,
  "discounts": [],
  "expires_at": 1796664144,
  "integration_identifier": null,
  "invoice": null,
  "invoice_creation": null,
  "livemode": false,
  "locale": null,
  "managed_payments": {
    "enabled": false
  },
  "marketing_attributions": null,
  "metadata": {},
  "mode": "subscription",
  "origin_context": null,
  "payment_intent": null,
  "payment_link": null,
  "payment_method_collection": "always",
  "payment_method_configuration_details": {
    "id": "pmc_1UjiUmRrtpjlwLuHtEVCc3rW",
    "parent": null
  },
  "payment_method_options": {
    "card": {
      "request_three_d_secure": "automatic"
    }
  },
  "payment_method_types": [
    "card",
    "klarna",
    "link",
    "cashapp",
    "amazon_pay"
  ],
  "payment_status": "unpaid",
  "permissions": null,
  "phone_number_collection": {
    "enabled": false
  },
  "recovered_from": null,
  "saved_payment_method_options": {
    "allow_redisplay_filters": [
      "always"
    ],
    "payment_method_remove": "disabled",
    "payment_method_save": null
  },
  "setup_intent": null,
  "shipping_address_collection": null,
  "shipping_cost": null,
  "shipping_options": [],
  "status": "open",
  "submit_type": null,
  "subscription": null,
  "success_url": "https://example.com/ok",
  "total_details": {
    "amount_discount": 0,
    "amount_shipping": 0,
    "amount_tax": 0
  },
  "ui_mode": "hosted_page",
  "url": "https://checkout.stripe.com/g/pay/cs_test_a0lBhLJE0OMXrRsI3cnWbR1APTzvoEKA0kXPWy80BL0TTOt5yYPWkbEMEg#fidnandhYHdWcXxpYCc%2FJ2FgY2RwaXEnKSdicyc%2FNiknZHVsTmB8Jz8ndW5acWB2cVowNFBvbFBCV3dxdW9pcklwTVR2ZG9HYUpxfHBpaWFdSHRJU0JdS059U3A3ZGZMaVdzbVVAak49UmtJTnFATzNiSl1rRD1gdV1Icl1oVWxOc31iVXd2fTZOVTU1TlNCPDV0dkwnKSdjd2poVmB3c2B3Jz9xd3BgKSdnZGZuYndqcGthRmppancnPycmY2NjY2NjJyknaWR8anBxUXx1YCc%2FJ3Zsa2JpYFpscWBoJ3gl",
  "wallet_options": null
}
```

### E2.5 — Subscriptions read (Subscriptions)

- Request: `GET /v1/subscriptions?limit=1`
- Expected: 200 list (possibly empty)
- Status: 403
- Response:
```json
{
  "error": {
    "code": "more_permissions_required",
    "message": "Permission denied. The provided key '[REDACTED KEY]' does not have the required permissions for this endpoint on account 'acct_1UjiUGRrtpjlwLuH'. Enabling Subscriptions Read ('subscription_read') permissions on this key would allow this request to continue. You can edit permissions at https://dashboard.stripe.com/b/acct_1UjiUGRrtpjlwLuH?destination=%2Ftest%2Fapikeys%2Fmk_1UjipeRrtpjlwLuHHKq8YM8a%2Fedit",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_H28fB4i6Xg223G",
    "type": "invalid_request_error"
  }
}
```

### E2.6 — Invoices read (Invoices: Read)

- Request: `GET /v1/invoices?limit=1`
- Expected: 200 list
- Status: 200
- Response:
```json
{
  "object": "list",
  "data": [
    {
      "id": "in_1Ujj6QRrtpjlwLuHNi50yIBN",
      "object": "invoice",
      "account_country": "US",
      "account_name": null,
      "account_tax_ids": null,
      "amount_due": 500,
      "amount_overpaid": 0,
      "amount_paid": 500,
      "amount_remaining": 0,
      "amount_shipping": 0,
      "application": null,
      "attempt_count": 0,
      "attempted": true,
      "auto_advance": false,
      "automatic_tax": {
        "disabled_reason": null,
        "enabled": false,
        "liability": null,
        "provider": null,
        "status": null
      },
      "automatically_finalizes_at": null,
      "billing_reason": "subscription_create",
      "collection_method": "charge_automatically",
      "created": 1796577598,
      "currency": "usd",
      "custom_fields": null,
      "customer": "cus_VlFbC4EMzhPoi6",
      "customer_account": null,
      "customer_address": {
        "city": null,
        "country": "IN",
        "line1": null,
        "line2": null,
        "postal_code": null,
        "state": null
      },
      "customer_email": "[email]",
      "customer_name": "Animesh Srivastava",
      "customer_phone": null,
      "customer_shipping": null,
      "customer_tax_exempt": "none",
      "customer_tax_ids": [],
      "default_payment_method": null,
      "default_source": null,
      "default_tax_rates": [],
      "description": null,
      "discounts": [],
      "due_date": null,
      "effective_at": 1796577598,
      "ending_balance": 0,
      "footer": null,
      "from_invoice": null,
      "hosted_invoice_url": "https://invoice.stripe.com/i/acct_1UjiUGRrtpjlwLuH/test_YWNjdF8xVWppVUdScnRwamx3THVILF9WbEZiaUdaWldaaUttenc1a3pTdE1JYmFDZUd4WW9oLDE4NzExODU0Ng0200VRQ0GgGh?s=ap",
      "invoice_pdf": "https://pay.stripe.com/invoice/acct_1UjiUGRrtpjlwLuH/test_YWNjdF8xVWppVUdScnRwamx3THVILF9WbEZiaUdaWldaaUttenc1a3pTdE1JYmFDZUd4WW9oLDE4NzExODU0Ng0200VRQ0GgGh/pdf?s=ap",
      "issuer": {
        "type": "self"
      },
      "last_finalization_error": null,
      "latest_revision": null,
      "lines": {
        "object": "list",
        "data": [
          {
            "id": "il_1Ujj6QRrtpjlwLuHzypPd2Hc",
            "object": "line_item",
            "amount": 500,
            "currency": "usd",
            "description": "1 \u00d7 Folio E2 plan (at $5.00 / month)",
            "discount_amounts": [],
            "discountable": true,
            "discounts": [],
            "invoice": "in_1Ujj6QRrtpjlwLuHNi50yIBN",
            "livemode": false,
            "metadata": {},
            "parent": {
              "invoice_item_details": null,
              "subscription_item_details": {
                "invoice_item": null,
                "proration": false,
                "proration_details": {
                  "credited_items": null
                },
                "subscription": "sub_1Ujj6RRrtpjlwLuHDCrx5M8Q",
                "subscription_item": "si_VlFbM8oInanoaF"
              },
              "type": "subscription_item_details"
            },
            "period": {
              "end": 1799255998,
              "start": 1796577598
            },
            "pretax_credit_amounts": [],
            "pricing": {
              "price_details": {
                "price": "price_1Ujj5fRrtpjlwLuH5Q51JnuQ",
                "product": "prod_VlFaM0CX02r9sh"
              },
              "type": "price_details",
              "unit_amount_decimal": "500"
            },
            "quantity": 1,
            "quantity_decimal": "1",
            "subtotal": 500,
            "taxes": []
          }
        ],
        "has_more": false,
        "total_count": 1,
        "url": "/v1/invoices/in_1Ujj6QRrtpjlwLuHNi50yIBN/lines"
      },
      "livemode": false,
      "metadata": {},
      "next_payment_attempt": null,
      "number": "KJVIKQTI-0001",
      "on_behalf_of": null,
      "parent": {
        "quote_details": null,
        "subscription_details": {
          "metadata": {},
          "subscription": "sub_1Ujj6RRrtpjlwLuHDCrx5M8Q"
        },
        "type": "subscription_details"
      },
      "payment_settings": {
        "default_mandate": null,
        "payment_method_options": {
          "acss_debit": null,
          "bancontact": null,
          "billie": null,
          "blik": null,
          "card": {
            "request_three_d_secure": "automatic"
          },
          "customer_balance": null,
          "konbini": null,
          "payto": null,
          "pix": null,
          "sepa_debit": null,
          "upi": null,
          "us_bank_account": null
        },
        "payment_method_types": null
      },
      "period_end": 1796577598,
      "period_start": 1796577598,
      "post_payment_credit_notes_amount": 0,
      "pre_payment_credit_notes_amount": 0,
      "receipt_number": null,
      "rendering": null,
      "shipping_cost": null,
      "shipping_details": null,
      "starting_balance": 0,
      "statement_descriptor": null,
      "status": "paid",
      "status_transitions": {
        "finalized_at": 1796577598,
        "marked_uncollectible_at": null,
        "paid_at": 1796577598,
        "voided_at": null
      },
      "subtotal": 500,
      "subtotal_excluding_tax": 500,
      "test_clock": null,
      "total": 500,
      "total_discount_amounts": [],
      "total_excluding_tax": 500,
      "total_pretax_credit_amounts": [],
      "total_taxes": [],
      "webhooks_delivered_at": 1796577598
    }
  ],
  "has_more": false,
  "url": "/v1/invoices"
}
```

### E2.7 — Deactivate the test price (Prices: Write) — cleanup

- Request: `POST /v1/prices/price_1Ujj8XRrtpjlwLuHZOqJTFmn — `active=false``
- Expected: 200 "active": false
- Status: 400
- Response:
```json
{
  "error": {
    "message": "This price cannot be archived because it is the default price of its product.",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_eTkVPviZF8oVZ7",
    "type": "invalid_request_error"
  }
}
```

### E3.1 — Create with a pinned api_version

- Request: `POST /v1/webhook_endpoints — `url=https://example.com/folio-stripe-e3&enabled_events[]=checkout.session.completed&enabled_events[]=invoice.paid&api_version=2026-11-18.endive&description=Folio%20E3%20(delete%20me)&metadata[folio]=e3``
- Expected: 200: id "we_…", "secret": "whsec_…" (present), "api_version": "2026-11-18.endive", "status": "enabled"
- Status: 200
- Response:
```json
{
  "id": "we_1UjjBDRrtpjlwLuHl0Ec5jsC",
  "object": "webhook_endpoint",
  "api_version": "2026-11-18.endive",
  "application": null,
  "created": 1796577895,
  "description": "Folio E3 (delete me)",
  "enabled_events": [
    "checkout.session.completed",
    "invoice.paid"
  ],
  "livemode": false,
  "metadata": {
    "folio": "e3"
  },
  "secret": "whsec_[REDACTED]",
  "status": "enabled",
  "url": "https://example.com/folio-stripe-e3"
}
```

### E3.2 — List. Expect the endpoint in "data" WITHOUT "secret"

- Request: `GET /v1/webhook_endpoints?limit=100`
- Expected: endpoint in "data" WITHOUT "secret"; "has_more" present. Confirms we match by exact URL
- Status: 200
- Response:
```json
{
  "object": "list",
  "data": [
    {
      "id": "we_1UjjBDRrtpjlwLuHl0Ec5jsC",
      "object": "webhook_endpoint",
      "api_version": "2026-11-18.endive",
      "application": null,
      "created": 1796577895,
      "description": "Folio E3 (delete me)",
      "enabled_events": [
        "checkout.session.completed",
        "invoice.paid"
      ],
      "livemode": false,
      "metadata": {
        "folio": "e3"
      },
      "status": "enabled",
      "url": "https://example.com/folio-stripe-e3"
    }
  ],
  "has_more": false,
  "url": "/v1/webhook_endpoints"
}
```

### E3.3 — Retrieve. Expect no "secret"

- Request: `GET /v1/webhook_endpoints/we_1UjjBDRrtpjlwLuHl0Ec5jsC`
- Expected: no "secret" (spec: "Only returned at creation")
- Status: 200
- Response:
```json
{
  "id": "we_1UjjBDRrtpjlwLuHl0Ec5jsC",
  "object": "webhook_endpoint",
  "api_version": "2026-11-18.endive",
  "application": null,
  "created": 1796577895,
  "description": "Folio E3 (delete me)",
  "enabled_events": [
    "checkout.session.completed",
    "invoice.paid"
  ],
  "livemode": false,
  "metadata": {
    "folio": "e3"
  },
  "status": "enabled",
  "url": "https://example.com/folio-stripe-e3"
}
```

### E3.4 — Update events + disable

- Request: `POST /v1/webhook_endpoints/we_1UjjBDRrtpjlwLuHl0Ec5jsC — `enabled_events[]=checkout.session.completed&enabled_events[]=customer.subscription.deleted&disabled=true``
- Expected: 200, "status": "disabled", enabled_events updated, still no "secret"
- Status: 200
- Response:
```json
{
  "id": "we_1UjjBDRrtpjlwLuHl0Ec5jsC",
  "object": "webhook_endpoint",
  "api_version": "2026-11-18.endive",
  "application": null,
  "created": 1796577895,
  "description": "Folio E3 (delete me)",
  "enabled_events": [
    "checkout.session.completed",
    "customer.subscription.deleted"
  ],
  "livemode": false,
  "metadata": {
    "folio": "e3"
  },
  "status": "disabled",
  "url": "https://example.com/folio-stripe-e3"
}
```

### E3.5 — Try to change api_version on update

- Request: `POST /v1/webhook_endpoints/we_1UjjBDRrtpjlwLuHl0Ec5jsC — `api_version=2026-10-28.endive``
- Expected: 400 (unknown/immutable parameter) — confirms the recreate rule
- Status: 400
- Response:
```json
{
  "error": {
    "code": "parameter_unknown",
    "doc_url": "https://stripe.com/docs/error-codes/parameter-unknown",
    "message": "Received unknown parameter: api_version",
    "param": "api_version",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_dW25VZHk5n1lKP",
    "type": "invalid_request_error"
  }
}
```

### E3.6 — Delete

- Request: `DELETE /v1/webhook_endpoints/we_1UjjBDRrtpjlwLuHl0Ec5jsC`
- Expected: 200 { "id": "we_…", "object": "webhook_endpoint", "deleted": true }
- Status: 200
- Response:
```json
{
  "id": "we_1UjjBDRrtpjlwLuHl0Ec5jsC",
  "object": "webhook_endpoint",
  "deleted": true
}
```

### E3.7 — Delete again

- Request: `DELETE /v1/webhook_endpoints/we_1UjjBDRrtpjlwLuHl0Ec5jsC`
- Expected: 404 (error.code "resource_missing")
- Status: 404
- Response:
```json
{
  "error": {
    "code": "resource_missing",
    "doc_url": "https://stripe.com/docs/error-codes/resource-missing",
    "message": "No such webhook endpoint: 'we_1UjjBDRrtpjlwLuHl0Ec5jsC'",
    "param": "webhook_endpoint",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_xHzjQYgCQPQJXP",
    "type": "invalid_request_error"
  }
}
```

### E4.1 — Create a session with an inline price (no catalog object)

- Request: `POST /v1/checkout/sessions — `mode=payment&line_items[0][quantity]=1&line_items[0][price_data][currency]=usd&line_items[0][price_data][unit_amount]=737&line_items[0][price_data][product_data][name]=Buy%20me%20a%20coffee&client_reference_id=po:00000000-0000-4000-8000-00000000e401&metadata[folio_ref]=po:00000000-0000-4000-8000-00000000e401&metadata[folio_project]=b7125caf-77ab-4965-81c5-4af62088dd06&payment_intent_data[metadata][folio_ref]=po:00000000-0000-4000-8000-00000000e401&customer_email=[email]&success_url=<returnUrl>&cancel_url=<returnUrl>` (Idempotency-Key: folio:po:00000000-0000-4000-8000-00000000e401:checkout)`
- Note: @returnUrl percent-encoding fix applied (see header). First run as literally written → 400 parameter_unknown ("provider", "back").
- Expected: 200: "url", "client_reference_id": "po:…", "metadata.folio_ref", "status": "open", "payment_status": "unpaid", "payment_intent": null (or an id — record which)
- Status: 200
- Response:
```json
{
  "id": "cs_test_a0xdBilhzbd3nmHCQHrPlGftIvZusxtR08pjV4lbfReYNTbrkQhcfL3dpc",
  "object": "checkout.session",
  "adaptive_pricing": {
    "enabled": true
  },
  "after_expiration": null,
  "allow_promotion_codes": null,
  "allowed_payment_method_types": null,
  "amount_subtotal": 737,
  "amount_total": 737,
  "automatic_tax": {
    "address_collection_precision": null,
    "enabled": false,
    "liability": null,
    "provider": null,
    "status": null
  },
  "billing_address_collection": null,
  "branding_settings": {
    "background_color": "#ffffff",
    "border_style": "rounded",
    "button_color": "#0074d4",
    "display_name": "",
    "font_family": "default",
    "icon": null,
    "logo": null
  },
  "cancel_url": "https://payments-lab-blue.vercel.app/checkout/return?url=/api/project/b7125caf-77ab-4965-81c5-4af62088dd06/payments/orders/e4&back=/byop/projects/b7125caf-77ab-4965-81c5-4af62088dd06/stripe/storefront&provider=stripe",
  "client_reference_id": "po:00000000-0000-4000-8000-00000000e401",
  "client_secret": null,
  "collected_information": {
    "business_name": null,
    "individual_name": null,
    "shipping_details": null
  },
  "consent": null,
  "consent_collection": null,
  "created": 1796578052,
  "currency": "usd",
  "currency_conversion": null,
  "custom_fields": [],
  "custom_text": {
    "after_submit": null,
    "shipping_address": null,
    "submit": null,
    "terms_of_service_acceptance": null
  },
  "customer": null,
  "customer_account": null,
  "customer_creation": "if_required",
  "customer_details": {
    "address": null,
    "business_name": null,
    "email": "[email]",
    "individual_name": null,
    "name": null,
    "phone": null,
    "tax_exempt": "none",
    "tax_ids": null
  },
  "customer_email": "[email]",
  "discounts": [],
  "expires_at": 1796664452,
  "integration_identifier": null,
  "invoice": null,
  "invoice_creation": {
    "enabled": false,
    "invoice_data": {
      "account_tax_ids": null,
      "custom_fields": null,
      "description": null,
      "footer": null,
      "issuer": null,
      "metadata": {},
      "rendering_options": null
    }
  },
  "livemode": false,
  "locale": null,
  "managed_payments": {
    "enabled": false
  },
  "marketing_attributions": null,
  "metadata": {
    "folio_project": "b7125caf-77ab-4965-81c5-4af62088dd06",
    "folio_ref": "po:00000000-0000-4000-8000-00000000e401"
  },
  "mode": "payment",
  "origin_context": null,
  "payment_intent": null,
  "payment_link": null,
  "payment_method_collection": "if_required",
  "payment_method_configuration_details": {
    "id": "pmc_1UjiUmRrtpjlwLuHtEVCc3rW",
    "parent": null
  },
  "payment_method_options": {
    "card": {
      "request_three_d_secure": "automatic"
    }
  },
  "payment_method_types": [
    "card",
    "klarna",
    "link",
    "cashapp",
    "amazon_pay"
  ],
  "payment_status": "unpaid",
  "permissions": null,
  "phone_number_collection": {
    "enabled": false
  },
  "recovered_from": null,
  "saved_payment_method_options": null,
  "setup_intent": null,
  "shipping_address_collection": null,
  "shipping_cost": null,
  "shipping_options": [],
  "status": "open",
  "submit_type": null,
  "subscription": null,
  "success_url": "https://payments-lab-blue.vercel.app/checkout/return?url=/api/project/b7125caf-77ab-4965-81c5-4af62088dd06/payments/orders/e4&back=/byop/projects/b7125caf-77ab-4965-81c5-4af62088dd06/stripe/storefront&provider=stripe",
  "total_details": {
    "amount_discount": 0,
    "amount_shipping": 0,
    "amount_tax": 0
  },
  "ui_mode": "hosted_page",
  "url": "https://checkout.stripe.com/g/pay/cs_test_a0xdBilhzbd3nmHCQHrPlGftIvZusxtR08pjV4lbfReYNTbrkQhcfL3dpc#fidnandhYHdWcXxpYCc%2FJ2FgY2RwaXEnKSdicyc%2FNiknZHVsTmB8Jz8ndW5acWB2cVowNFBvbFBCV3dxdW9pcklwTVR2ZG9HYUpxfHBpaWFdSHRJU0JdS059U3A3ZGZMaVdzbVVAak49UmtJTnFATzNiSl1rRD1gdV1Icl1oVWxOc31iVXd2fTZOVTU1TlNCPDV0dkwnKSdjd2poVmB3c2B3Jz9xd3BgKSdnZGZuYndqcGthRmppancnPycmY2NjY2NjJyknaWR8anBxUXx1YCc%2FJ3Zsa2JpYFpscWBoJ3gl",
  "wallet_options": null
}
```

### E4.2 — Session after paying (decline then success in the same page)

- Request: `GET /v1/checkout/sessions/cs_test_a0xdBilhzbd3nmHCQHrPlGftIvZusxtR08pjV4lbfReYNTbrkQhcfL3dpc`
- Expected: "status": "complete", "payment_status": "paid", "payment_intent": "pi_…", "amount_total": 737
- Status: 200
- Response:
```json
{
  "id": "cs_test_a0xdBilhzbd3nmHCQHrPlGftIvZusxtR08pjV4lbfReYNTbrkQhcfL3dpc",
  "object": "checkout.session",
  "adaptive_pricing": {
    "enabled": true
  },
  "after_expiration": null,
  "allow_promotion_codes": null,
  "allowed_payment_method_types": null,
  "amount_subtotal": 737,
  "amount_total": 737,
  "automatic_tax": {
    "address_collection_precision": null,
    "enabled": false,
    "liability": null,
    "provider": null,
    "status": null
  },
  "billing_address_collection": null,
  "branding_settings": {
    "background_color": "#ffffff",
    "border_style": "rounded",
    "button_color": "#0074d4",
    "display_name": "",
    "font_family": "default",
    "icon": null,
    "logo": null
  },
  "cancel_url": "https://payments-lab-blue.vercel.app/checkout/return?url=/api/project/b7125caf-77ab-4965-81c5-4af62088dd06/payments/orders/e4&back=/byop/projects/b7125caf-77ab-4965-81c5-4af62088dd06/stripe/storefront&provider=stripe",
  "client_reference_id": "po:00000000-0000-4000-8000-00000000e401",
  "client_secret": null,
  "collected_information": {
    "business_name": null,
    "individual_name": null,
    "shipping_details": null
  },
  "consent": null,
  "consent_collection": null,
  "created": 1796578052,
  "currency": "usd",
  "currency_conversion": null,
  "custom_fields": [],
  "custom_text": {
    "after_submit": null,
    "shipping_address": null,
    "submit": null,
    "terms_of_service_acceptance": null
  },
  "customer": null,
  "customer_account": null,
  "customer_creation": "if_required",
  "customer_details": {
    "address": {
      "city": null,
      "country": "IN",
      "line1": null,
      "line2": null,
      "postal_code": null,
      "state": null
    },
    "business_name": null,
    "email": "[email]",
    "individual_name": null,
    "name": "Animesh Srivastava",
    "phone": null,
    "tax_exempt": "none",
    "tax_ids": []
  },
  "customer_email": "[email]",
  "discounts": [],
  "expires_at": 1796664452,
  "integration_identifier": null,
  "invoice": null,
  "invoice_creation": {
    "enabled": false,
    "invoice_data": {
      "account_tax_ids": null,
      "custom_fields": null,
      "description": null,
      "footer": null,
      "issuer": null,
      "metadata": {},
      "rendering_options": null
    }
  },
  "livemode": false,
  "locale": null,
  "managed_payments": {
    "enabled": false
  },
  "marketing_attributions": null,
  "metadata": {
    "folio_project": "b7125caf-77ab-4965-81c5-4af62088dd06",
    "folio_ref": "po:00000000-0000-4000-8000-00000000e401"
  },
  "mode": "payment",
  "origin_context": null,
  "payment_intent": "pi_3UjjF8RrtpjlwLuH00Sh9zkI",
  "payment_link": null,
  "payment_method_collection": "if_required",
  "payment_method_configuration_details": {
    "id": "pmc_1UjiUmRrtpjlwLuHtEVCc3rW",
    "parent": null
  },
  "payment_method_options": {
    "card": {
      "request_three_d_secure": "automatic"
    }
  },
  "payment_method_types": [
    "card",
    "link"
  ],
  "payment_status": "paid",
  "permissions": null,
  "phone_number_collection": {
    "enabled": false
  },
  "presentment_details": {
    "presentment_amount": 71261,
    "presentment_currency": "inr"
  },
  "recovered_from": null,
  "saved_payment_method_options": null,
  "setup_intent": null,
  "shipping_address_collection": null,
  "shipping_cost": null,
  "shipping_options": [],
  "status": "complete",
  "submit_type": null,
  "subscription": null,
  "success_url": "https://payments-lab-blue.vercel.app/checkout/return?url=/api/project/b7125caf-77ab-4965-81c5-4af62088dd06/payments/orders/e4&back=/byop/projects/b7125caf-77ab-4965-81c5-4af62088dd06/stripe/storefront&provider=stripe",
  "total_details": {
    "amount_discount": 0,
    "amount_shipping": 0,
    "amount_tax": 0
  },
  "ui_mode": "hosted_page",
  "url": null,
  "wallet_options": null
}
```

### E4.3 — The PaymentIntent

- Request: `GET /v1/payment_intents/pi_3UjjF8RrtpjlwLuH00Sh9zkI`
- Expected: "metadata": { "folio_ref": "po:…" }, "status": "succeeded", "latest_charge": "ch_…"
- Status: 200
- Response:
```json
{
  "id": "pi_3UjjF8RrtpjlwLuH00Sh9zkI",
  "object": "payment_intent",
  "allowed_payment_method_types": [
    "card",
    "link"
  ],
  "amount": 737,
  "amount_capturable": 0,
  "amount_details": {
    "tip": {}
  },
  "amount_received": 737,
  "application": null,
  "application_fee_amount": null,
  "automatic_payment_methods": null,
  "canceled_at": null,
  "cancellation_reason": null,
  "capture_method": "automatic_async",
  "client_secret": "pi_3UjjF8RrtpjlwLuH00Sh9zkI_secret_m6FYgBRFB10AbBeK751VStsBq",
  "confirmation_method": "automatic",
  "created": 1796578138,
  "currency": "usd",
  "customer": null,
  "customer_account": null,
  "description": null,
  "excluded_payment_method_types": null,
  "last_payment_error": null,
  "latest_charge": "ch_3UjjF8RrtpjlwLuH0wafrMX5",
  "livemode": false,
  "managed_payments": {
    "enabled": false
  },
  "metadata": {
    "folio_ref": "po:00000000-0000-4000-8000-00000000e401"
  },
  "next_action": null,
  "on_behalf_of": null,
  "payment_details": {
    "customer_reference": null,
    "order_reference": "cs_test_a0xdBilhzbd3nmHCQHrPlGftIvZusxtR08pjV4lbfReYNTbrkQhcfL3dpc"
  },
  "payment_method": "pm_1UjjFPRrtpjlwLuHi0wkq67N",
  "payment_method_configuration_details": null,
  "payment_method_options": {
    "card": {
      "installments": null,
      "mandate_options": null,
      "network": null,
      "request_three_d_secure": "automatic"
    },
    "link": {
      "persistent_token": null
    }
  },
  "payment_method_types": [
    "card",
    "link"
  ],
  "payment_record": null,
  "presentment_details": {
    "presentment_amount": 71261,
    "presentment_currency": "inr"
  },
  "processing": null,
  "receipt_email": null,
  "review": null,
  "setup_future_usage": null,
  "shared_payment_granted_token": null,
  "shipping": null,
  "source": null,
  "statement_descriptor": null,
  "statement_descriptor_suffix": null,
  "status": "succeeded",
  "transfer_data": null,
  "transfer_group": null
}
```

### E4.4 — How many PaymentIntents did the decline + success create?

- Request: `GET /v1/payment_intents?limit=5`
- Expected: Expect 1 (the retry reuses it). Record the count
- Status: 200
- Response:
```json
{
  "object": "list",
  "data": [
    {
      "id": "pi_3UjjF8RrtpjlwLuH00Sh9zkI",
      "object": "payment_intent",
      "allowed_payment_method_types": [
        "card",
        "link"
      ],
      "amount": 737,
      "amount_capturable": 0,
      "amount_details": {
        "tip": {}
      },
      "amount_received": 737,
      "application": null,
      "application_fee_amount": null,
      "automatic_payment_methods": null,
      "canceled_at": null,
      "cancellation_reason": null,
      "capture_method": "automatic_async",
      "client_secret": "pi_3UjjF8RrtpjlwLuH00Sh9zkI_secret_m6FYgBRFB10AbBeK751VStsBq",
      "confirmation_method": "automatic",
      "created": 1796578138,
      "currency": "usd",
      "customer": null,
      "customer_account": null,
      "description": null,
      "excluded_payment_method_types": null,
      "last_payment_error": null,
      "latest_charge": "ch_3UjjF8RrtpjlwLuH0wafrMX5",
      "livemode": false,
      "managed_payments": {
        "enabled": false
      },
      "metadata": {
        "folio_ref": "po:00000000-0000-4000-8000-00000000e401"
      },
      "next_action": null,
      "on_behalf_of": null,
      "payment_details": {
        "customer_reference": null,
        "order_reference": "cs_test_a0xdBilhzbd3nmHCQHrPlGftIvZusxtR08pjV4lbfReYNTbrkQhcfL3dpc"
      },
      "payment_method": "pm_1UjjFPRrtpjlwLuHi0wkq67N",
      "payment_method_configuration_details": null,
      "payment_method_options": {
        "card": {
          "installments": null,
          "mandate_options": null,
          "network": null,
          "request_three_d_secure": "automatic"
        },
        "link": {
          "persistent_token": null
        }
      },
      "payment_method_types": [
        "card",
        "link"
      ],
      "payment_record": null,
      "presentment_details": {
        "presentment_amount": 71261,
        "presentment_currency": "inr"
      },
      "processing": null,
      "receipt_email": null,
      "review": null,
      "setup_future_usage": null,
      "shared_payment_granted_token": null,
      "shipping": null,
      "source": null,
      "statement_descriptor": null,
      "statement_descriptor_suffix": null,
      "status": "succeeded",
      "transfer_data": null,
      "transfer_group": null
    },
    {
      "id": "pi_3Ujj6QRrtpjlwLuH12n0Idht",
      "object": "payment_intent",
      "allowed_payment_method_types": [
        "card",
        "link"
      ],
      "amount": 500,
      "amount_capturable": 0,
      "amount_details": {
        "tip": {}
      },
      "amount_received": 500,
      "application": null,
      "application_fee_amount": null,
      "automatic_payment_methods": null,
      "canceled_at": null,
      "cancellation_reason": null,
      "capture_method": "automatic",
      "client_secret": "pi_3Ujj6QRrtpjlwLuH12n0Idht_secret_t3sIBrANuSZ41P3W4si3ooG02",
      "confirmation_method": "automatic",
      "created": 1796577598,
      "currency": "usd",
      "customer": "cus_VlFbC4EMzhPoi6",
      "customer_account": null,
      "description": "Subscription creation",
      "excluded_payment_method_types": null,
      "last_payment_error": null,
      "latest_charge": "ch_3Ujj6QRrtpjlwLuH1Anq9yJo",
      "livemode": false,
      "managed_payments": {
        "enabled": false
      },
      "metadata": {},
      "next_action": null,
      "on_behalf_of": null,
      "payment_details": {
        "customer_reference": null,
        "order_reference": "in_1Ujj6QRrtpjlwLuHNi50yIBN"
      },
      "payment_method": "pm_1Ujj6PRrtpjlwLuHrAr4r3JP",
      "payment_method_configuration_details": null,
      "payment_method_options": {
        "card": {
          "installments": null,
          "mandate_options": null,
          "network": null,
          "request_three_d_secure": "automatic",
          "setup_future_usage": "off_session"
        },
        "link": {
          "persistent_token": null
        }
      },
      "payment_method_types": [
        "card",
        "link"
      ],
      "payment_record": null,
      "presentment_details": {
        "presentment_amount": 48346,
        "presentment_currency": "inr"
      },
      "processing": null,
      "receipt_email": null,
      "review": null,
      "setup_future_usage": "off_session",
      "shared_payment_granted_token": null,
      "shipping": null,
      "source": null,
      "statement_descriptor": null,
      "statement_descriptor_suffix": null,
      "status": "succeeded",
      "transfer_data": null,
      "transfer_group": null
    }
  ],
  "has_more": false,
  "url": "/v1/payment_intents"
}
```

### E4.5 — Same Idempotency-Key, different amount

- Request: `POST /v1/checkout/sessions — `mode=payment&…unit_amount=999…&success_url=<returnUrl>` (same Idempotency-Key as E4.1)`
- Expected: 400 idempotency_error (confirms our key scheme is safe)
- Status: 400
- Response:
```json
{
  "error": {
    "message": "Keys for idempotent requests can only be used with the same parameters they were first used with. Try using a key other than 'folio:po:00000000-0000-4000-8000-00000000e401:checkout' if you meant to execute a different request.",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_0oZqixBt2miTJi",
    "type": "idempotency_error"
  }
}
```

### E4.6 — Below the minimum (USD 0.50)

- Request: `POST /v1/checkout/sessions — `mode=payment&…unit_amount=10…&success_url=<returnUrl>``
- Expected: 400 invalid_request_error; record code + message (surfaces as PaymentRequestRejectedError)
- Status: 400
- Response:
```json
{
  "error": {
    "code": "amount_too_small",
    "doc_url": "https://stripe.com/docs/error-codes/amount-too-small",
    "message": "The Checkout Session's total amount due must add up to at least $0.50 USD",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_YWmZxZnx7tYsZj",
    "type": "invalid_request_error"
  }
}
```

### E5.1 — Plan = recurring Price (+ Product)

- Request: `POST /v1/prices — `currency=usd&unit_amount=499&recurring[interval]=month&product_data[name]=Folio%20E5%20Premium%20Monthly&metadata[folio_kind]=subscription_plan``
- Expected: "id": "price_…", "recurring.interval": "month"
- Status: 200
- Response:
```json
{
  "id": "price_1UjjGNRrtpjlwLuHIYOpkgzQ",
  "object": "price",
  "active": true,
  "billing_scheme": "per_unit",
  "created": 1796578215,
  "currency": "usd",
  "custom_unit_amount": null,
  "livemode": false,
  "lookup_key": null,
  "metadata": {
    "folio_kind": "subscription_plan"
  },
  "nickname": null,
  "product": "prod_VlFlhUaX4zMxhv",
  "recurring": {
    "interval": "month",
    "interval_count": 1,
    "meter": null,
    "trial_period_days": null,
    "usage_type": "licensed"
  },
  "tax_behavior": "unspecified",
  "tiers_mode": null,
  "transform_quantity": null,
  "type": "recurring",
  "unit_amount": 499,
  "unit_amount_decimal": "499"
}
```

### E5.2 — Subscription session

- Request: `POST /v1/checkout/sessions — `mode=subscription&line_items[0][price]=price_1UjjGNRrtpjlwLuHIYOpkgzQ&line_items[0][quantity]=1&client_reference_id=ps:00000000-0000-4000-8000-00000000e501&metadata[folio_ref]=ps:…&subscription_data[metadata][folio_ref]=ps:…&customer_email=[email]&success_url=<returnUrl>&cancel_url=<returnUrl>``
- Expected: "url", "client_reference_id": "ps:…"
- Status: 200
- Response:
```json
{
  "id": "cs_test_a0KAIxVWwQuy8GaG8zoRicrcoKoa8IfGsL3PtcpHqPGOv2XV53kuF8oBUp",
  "object": "checkout.session",
  "adaptive_pricing": {
    "enabled": true
  },
  "after_expiration": null,
  "allow_promotion_codes": null,
  "allowed_payment_method_types": null,
  "amount_subtotal": 499,
  "amount_total": 499,
  "automatic_tax": {
    "address_collection_precision": null,
    "enabled": false,
    "liability": null,
    "provider": null,
    "status": null
  },
  "billing_address_collection": null,
  "branding_settings": {
    "background_color": "#ffffff",
    "border_style": "rounded",
    "button_color": "#0074d4",
    "display_name": "",
    "font_family": "default",
    "icon": null,
    "logo": null
  },
  "cancel_url": "https://payments-lab-blue.vercel.app/checkout/return?url=/api/project/b7125caf-77ab-4965-81c5-4af62088dd06/payments/subscriptions/e5&back=/byop/projects/b7125caf-77ab-4965-81c5-4af62088dd06/stripe/storefront&provider=stripe",
  "client_reference_id": "ps:00000000-0000-4000-8000-00000000e501",
  "client_secret": null,
  "collected_information": {
    "business_name": null,
    "individual_name": null,
    "shipping_details": null
  },
  "consent": null,
  "consent_collection": null,
  "created": 1796578217,
  "currency": "usd",
  "currency_conversion": null,
  "custom_fields": [],
  "custom_text": {
    "after_submit": null,
    "shipping_address": null,
    "submit": null,
    "terms_of_service_acceptance": null
  },
  "customer": null,
  "customer_account": null,
  "customer_creation": "always",
  "customer_details": {
    "address": null,
    "business_name": null,
    "email": "[email]",
    "individual_name": null,
    "name": null,
    "phone": null,
    "tax_exempt": "none",
    "tax_ids": null
  },
  "customer_email": "[email]",
  "discounts": [],
  "expires_at": 1796664617,
  "integration_identifier": null,
  "invoice": null,
  "invoice_creation": null,
  "livemode": false,
  "locale": null,
  "managed_payments": {
    "enabled": false
  },
  "marketing_attributions": null,
  "metadata": {
    "folio_ref": "ps:00000000-0000-4000-8000-00000000e501"
  },
  "mode": "subscription",
  "origin_context": null,
  "payment_intent": null,
  "payment_link": null,
  "payment_method_collection": "always",
  "payment_method_configuration_details": {
    "id": "pmc_1UjiUmRrtpjlwLuHtEVCc3rW",
    "parent": null
  },
  "payment_method_options": {
    "card": {
      "request_three_d_secure": "automatic"
    }
  },
  "payment_method_types": [
    "card",
    "klarna",
    "link",
    "cashapp",
    "amazon_pay"
  ],
  "payment_status": "unpaid",
  "permissions": null,
  "phone_number_collection": {
    "enabled": false
  },
  "recovered_from": null,
  "saved_payment_method_options": {
    "allow_redisplay_filters": [
      "always"
    ],
    "payment_method_remove": "disabled",
    "payment_method_save": null
  },
  "setup_intent": null,
  "shipping_address_collection": null,
  "shipping_cost": null,
  "shipping_options": [],
  "status": "open",
  "submit_type": null,
  "subscription": null,
  "success_url": "https://payments-lab-blue.vercel.app/checkout/return?url=/api/project/b7125caf-77ab-4965-81c5-4af62088dd06/payments/subscriptions/e5&back=/byop/projects/b7125caf-77ab-4965-81c5-4af62088dd06/stripe/storefront&provider=stripe",
  "total_details": {
    "amount_discount": 0,
    "amount_shipping": 0,
    "amount_tax": 0
  },
  "ui_mode": "hosted_page",
  "url": "https://checkout.stripe.com/g/pay/cs_test_a0KAIxVWwQuy8GaG8zoRicrcoKoa8IfGsL3PtcpHqPGOv2XV53kuF8oBUp#fidnandhYHdWcXxpYCc%2FJ2FgY2RwaXEnKSdicyc%2FNiknZHVsTmB8Jz8ndW5acWB2cVowNFBvbFBCV3dxdW9pcklwTVR2ZG9HYUpxfHBpaWFdSHRJU0JdS059U3A3ZGZMaVdzbVVAak49UmtJTnFATzNiSl1rRD1gdV1Icl1oVWxOc31iVXd2fTZOVTU1TlNCPDV0dkwnKSdjd2poVmB3c2B3Jz9xd3BgKSdnZGZuYndqcGthRmppancnPycmY2NjY2NjJyknaWR8anBxUXx1YCc%2FJ3Zsa2JpYFpscWBoJ3gl",
  "wallet_options": null
}
```

### E5.3 — BEFORE paying — is "subscription" null?

- Request: `GET /v1/checkout/sessions/cs_test_a0KAIxVWwQuy8GaG8zoRicrcoKoa8IfGsL3PtcpHqPGOv2XV53kuF8oBUp`
- Expected: "subscription" null → createSubscription returns no providerRef; an id → we can store it
- Status: 200
- Response:
```json
{
  "id": "cs_test_a0KAIxVWwQuy8GaG8zoRicrcoKoa8IfGsL3PtcpHqPGOv2XV53kuF8oBUp",
  "object": "checkout.session",
  "adaptive_pricing": {
    "enabled": true
  },
  "after_expiration": null,
  "allow_promotion_codes": null,
  "allowed_payment_method_types": null,
  "amount_subtotal": 499,
  "amount_total": 499,
  "automatic_tax": {
    "address_collection_precision": null,
    "enabled": false,
    "liability": null,
    "provider": null,
    "status": null
  },
  "billing_address_collection": null,
  "branding_settings": {
    "background_color": "#ffffff",
    "border_style": "rounded",
    "button_color": "#0074d4",
    "display_name": "",
    "font_family": "default",
    "icon": null,
    "logo": null
  },
  "cancel_url": "https://payments-lab-blue.vercel.app/checkout/return?url=/api/project/b7125caf-77ab-4965-81c5-4af62088dd06/payments/subscriptions/e5&back=/byop/projects/b7125caf-77ab-4965-81c5-4af62088dd06/stripe/storefront&provider=stripe",
  "client_reference_id": "ps:00000000-0000-4000-8000-00000000e501",
  "client_secret": null,
  "collected_information": {
    "business_name": null,
    "individual_name": null,
    "shipping_details": null
  },
  "consent": null,
  "consent_collection": null,
  "created": 1796578217,
  "currency": "usd",
  "currency_conversion": null,
  "custom_fields": [],
  "custom_text": {
    "after_submit": null,
    "shipping_address": null,
    "submit": null,
    "terms_of_service_acceptance": null
  },
  "customer": null,
  "customer_account": null,
  "customer_creation": "always",
  "customer_details": {
    "address": null,
    "business_name": null,
    "email": "[email]",
    "individual_name": null,
    "name": null,
    "phone": null,
    "tax_exempt": "none",
    "tax_ids": null
  },
  "customer_email": "[email]",
  "discounts": [],
  "expires_at": 1796664617,
  "integration_identifier": null,
  "invoice": null,
  "invoice_creation": null,
  "livemode": false,
  "locale": null,
  "managed_payments": {
    "enabled": false
  },
  "marketing_attributions": null,
  "metadata": {
    "folio_ref": "ps:00000000-0000-4000-8000-00000000e501"
  },
  "mode": "subscription",
  "origin_context": null,
  "payment_intent": null,
  "payment_link": null,
  "payment_method_collection": "always",
  "payment_method_configuration_details": {
    "id": "pmc_1UjiUmRrtpjlwLuHtEVCc3rW",
    "parent": null
  },
  "payment_method_options": {
    "card": {
      "request_three_d_secure": "automatic"
    }
  },
  "payment_method_types": [
    "card",
    "klarna",
    "link",
    "cashapp",
    "amazon_pay"
  ],
  "payment_status": "unpaid",
  "permissions": null,
  "phone_number_collection": {
    "enabled": false
  },
  "recovered_from": null,
  "saved_payment_method_options": {
    "allow_redisplay_filters": [
      "always"
    ],
    "payment_method_remove": "disabled",
    "payment_method_save": null
  },
  "setup_intent": null,
  "shipping_address_collection": null,
  "shipping_cost": null,
  "shipping_options": [],
  "status": "open",
  "submit_type": null,
  "subscription": null,
  "success_url": "https://payments-lab-blue.vercel.app/checkout/return?url=/api/project/b7125caf-77ab-4965-81c5-4af62088dd06/payments/subscriptions/e5&back=/byop/projects/b7125caf-77ab-4965-81c5-4af62088dd06/stripe/storefront&provider=stripe",
  "total_details": {
    "amount_discount": 0,
    "amount_shipping": 0,
    "amount_tax": 0
  },
  "ui_mode": "hosted_page",
  "url": "https://checkout.stripe.com/g/pay/cs_test_a0KAIxVWwQuy8GaG8zoRicrcoKoa8IfGsL3PtcpHqPGOv2XV53kuF8oBUp#fidnandhYHdWcXxpYCc%2FJ2FgY2RwaXEnKSdicyc%2FNiknZHVsTmB8Jz8ndW5acWB2cVowNFBvbFBCV3dxdW9pcklwTVR2ZG9HYUpxfHBpaWFdSHRJU0JdS059U3A3ZGZMaVdzbVVAak49UmtJTnFATzNiSl1rRD1gdV1Icl1oVWxOc31iVXd2fTZOVTU1TlNCPDV0dkwnKSdjd2poVmB3c2B3Jz9xd3BgKSdnZGZuYndqcGthRmppancnPycmY2NjY2NjJyknaWR8anBxUXx1YCc%2FJ3Zsa2JpYFpscWBoJ3gl",
  "wallet_options": null
}
```

### E5.4 — After paying (decline then success in the same page)

- Request: `GET /v1/checkout/sessions/cs_test_a0KAIxVWwQuy8GaG8zoRicrcoKoa8IfGsL3PtcpHqPGOv2XV53kuF8oBUp`
- Expected: "status": "complete", "subscription": "sub_…", "invoice": "in_…", "payment_status": "paid"
- Status: 200
- Response:
```json
{
  "id": "cs_test_a0KAIxVWwQuy8GaG8zoRicrcoKoa8IfGsL3PtcpHqPGOv2XV53kuF8oBUp",
  "object": "checkout.session",
  "adaptive_pricing": {
    "enabled": true
  },
  "after_expiration": null,
  "allow_promotion_codes": null,
  "allowed_payment_method_types": null,
  "amount_subtotal": 499,
  "amount_total": 499,
  "automatic_tax": {
    "address_collection_precision": null,
    "enabled": false,
    "liability": null,
    "provider": null,
    "status": null
  },
  "billing_address_collection": null,
  "branding_settings": {
    "background_color": "#ffffff",
    "border_style": "rounded",
    "button_color": "#0074d4",
    "display_name": "",
    "font_family": "default",
    "icon": null,
    "logo": null
  },
  "cancel_url": "https://payments-lab-blue.vercel.app/checkout/return?url=/api/project/b7125caf-77ab-4965-81c5-4af62088dd06/payments/subscriptions/e5&back=/byop/projects/b7125caf-77ab-4965-81c5-4af62088dd06/stripe/storefront&provider=stripe",
  "client_reference_id": "ps:00000000-0000-4000-8000-00000000e501",
  "client_secret": null,
  "collected_information": {
    "business_name": null,
    "individual_name": null,
    "shipping_details": null
  },
  "consent": null,
  "consent_collection": null,
  "created": 1796578217,
  "currency": "usd",
  "currency_conversion": null,
  "custom_fields": [],
  "custom_text": {
    "after_submit": null,
    "shipping_address": null,
    "submit": null,
    "terms_of_service_acceptance": null
  },
  "customer": "cus_VlFmyklAfSwKFh",
  "customer_account": null,
  "customer_creation": "always",
  "customer_details": {
    "address": {
      "city": null,
      "country": "IN",
      "line1": null,
      "line2": null,
      "postal_code": null,
      "state": null
    },
    "business_name": null,
    "email": "[email]",
    "individual_name": null,
    "name": "Animesh Srivastava",
    "phone": null,
    "tax_exempt": "none",
    "tax_ids": []
  },
  "customer_email": "[email]",
  "discounts": [],
  "expires_at": 1796664617,
  "integration_identifier": null,
  "invoice": "in_1UjjHGRrtpjlwLuHZxbJOzSE",
  "invoice_creation": null,
  "livemode": false,
  "locale": null,
  "managed_payments": {
    "enabled": false
  },
  "marketing_attributions": null,
  "metadata": {
    "folio_ref": "ps:00000000-0000-4000-8000-00000000e501"
  },
  "mode": "subscription",
  "origin_context": null,
  "payment_intent": null,
  "payment_link": null,
  "payment_method_collection": "always",
  "payment_method_configuration_details": {
    "id": "pmc_1UjiUmRrtpjlwLuHtEVCc3rW",
    "parent": null
  },
  "payment_method_options": {
    "card": {
      "request_three_d_secure": "automatic"
    }
  },
  "payment_method_types": [
    "card",
    "link"
  ],
  "payment_status": "paid",
  "permissions": null,
  "phone_number_collection": {
    "enabled": false
  },
  "presentment_details": {
    "presentment_amount": 48249,
    "presentment_currency": "inr"
  },
  "recovered_from": null,
  "saved_payment_method_options": {
    "allow_redisplay_filters": [
      "always"
    ],
    "payment_method_remove": "disabled",
    "payment_method_save": null
  },
  "setup_intent": null,
  "shipping_address_collection": null,
  "shipping_cost": null,
  "shipping_options": [],
  "status": "complete",
  "submit_type": null,
  "subscription": "sub_1UjjHHRrtpjlwLuHZvO8Sm6P",
  "success_url": "https://payments-lab-blue.vercel.app/checkout/return?url=/api/project/b7125caf-77ab-4965-81c5-4af62088dd06/payments/subscriptions/e5&back=/byop/projects/b7125caf-77ab-4965-81c5-4af62088dd06/stripe/storefront&provider=stripe",
  "total_details": {
    "amount_discount": 0,
    "amount_shipping": 0,
    "amount_tax": 0
  },
  "ui_mode": "hosted_page",
  "url": null,
  "wallet_options": null
}
```

### E5.5 — The subscription — status mapping + period fields

- Request: `GET /v1/subscriptions/sub_1UjjHHRrtpjlwLuHZvO8Sm6P`
- Expected: "status": "active", "metadata.folio_ref", "items.data[0].current_period_start/end" set (and NO top-level current_period_end at this version)
- Status: 403
- Response:
```json
{
  "error": {
    "code": "more_permissions_required",
    "message": "Permission denied. The provided key '[REDACTED KEY]' does not have the required permissions for this endpoint on account 'acct_1UjiUGRrtpjlwLuH'. Enabling Subscriptions Read ('subscription_read') permissions on this key would allow this request to continue. You can edit permissions at https://dashboard.stripe.com/b/acct_1UjiUGRrtpjlwLuH?destination=%2Ftest%2Fapikeys%2Fmk_1UjipeRrtpjlwLuHHKq8YM8a%2Fedit",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_0gU8azynrtSgyZ",
    "type": "invalid_request_error"
  }
}
```

### E5.6 — The first invoice

- Request: `GET /v1/invoices/in_1UjjHGRrtpjlwLuHZxbJOzSE`
- Expected: "billing_reason": "subscription_create", "amount_paid": 499, "currency": "usd", "parent.type": "subscription_details", "parent.subscription_details.metadata.folio_ref": "ps:…", "lines.data[0].period.start/end" = the service period. Record whether "payments" is in the response
- Status: 200
- Response:
```json
{
  "id": "in_1UjjHGRrtpjlwLuHZxbJOzSE",
  "object": "invoice",
  "account_country": "US",
  "account_name": null,
  "account_tax_ids": null,
  "amount_due": 499,
  "amount_overpaid": 0,
  "amount_paid": 499,
  "amount_remaining": 0,
  "amount_shipping": 0,
  "application": null,
  "attempt_count": 0,
  "attempted": true,
  "auto_advance": false,
  "automatic_tax": {
    "disabled_reason": null,
    "enabled": false,
    "liability": null,
    "provider": null,
    "status": null
  },
  "automatically_finalizes_at": null,
  "billing_reason": "subscription_create",
  "collection_method": "charge_automatically",
  "created": 1796578270,
  "currency": "usd",
  "custom_fields": null,
  "customer": "cus_VlFmyklAfSwKFh",
  "customer_account": null,
  "customer_address": {
    "city": null,
    "country": "IN",
    "line1": null,
    "line2": null,
    "postal_code": null,
    "state": null
  },
  "customer_email": "[email]",
  "customer_name": "Animesh Srivastava",
  "customer_phone": null,
  "customer_shipping": null,
  "customer_tax_exempt": "none",
  "customer_tax_ids": [],
  "default_payment_method": null,
  "default_source": null,
  "default_tax_rates": [],
  "description": null,
  "discounts": [],
  "due_date": null,
  "effective_at": 1796578270,
  "ending_balance": 0,
  "footer": null,
  "from_invoice": null,
  "hosted_invoice_url": "https://invoice.stripe.com/i/acct_1UjiUGRrtpjlwLuH/test_YWNjdF8xVWppVUdScnRwamx3THVILF9WbEZtTkVlVEZEdDZBcFBmcHNLMnpSNVFKWGJQWjlNLDE4NzExOTEwNw0200nrWZ3bNz?s=ap",
  "invoice_pdf": "https://pay.stripe.com/invoice/acct_1UjiUGRrtpjlwLuH/test_YWNjdF8xVWppVUdScnRwamx3THVILF9WbEZtTkVlVEZEdDZBcFBmcHNLMnpSNVFKWGJQWjlNLDE4NzExOTEwNw0200nrWZ3bNz/pdf?s=ap",
  "issuer": {
    "type": "self"
  },
  "last_finalization_error": null,
  "latest_revision": null,
  "lines": {
    "object": "list",
    "data": [
      {
        "id": "il_1UjjHGRrtpjlwLuHvrPzZxYV",
        "object": "line_item",
        "amount": 499,
        "currency": "usd",
        "description": "1 \u00d7 Folio E5 Premium Monthly (at $4.99 / month)",
        "discount_amounts": [],
        "discountable": true,
        "discounts": [],
        "invoice": "in_1UjjHGRrtpjlwLuHZxbJOzSE",
        "livemode": false,
        "metadata": {
          "folio_ref": "ps:00000000-0000-4000-8000-00000000e501"
        },
        "parent": {
          "invoice_item_details": null,
          "subscription_item_details": {
            "invoice_item": null,
            "proration": false,
            "proration_details": {
              "credited_items": null
            },
            "subscription": "sub_1UjjHHRrtpjlwLuHZvO8Sm6P",
            "subscription_item": "si_VlFmsRzgt25ta7"
          },
          "type": "subscription_item_details"
        },
        "period": {
          "end": 1799256670,
          "start": 1796578270
        },
        "pretax_credit_amounts": [],
        "pricing": {
          "price_details": {
            "price": "price_1UjjGNRrtpjlwLuHIYOpkgzQ",
            "product": "prod_VlFlhUaX4zMxhv"
          },
          "type": "price_details",
          "unit_amount_decimal": "499"
        },
        "quantity": 1,
        "quantity_decimal": "1",
        "subtotal": 499,
        "taxes": []
      }
    ],
    "has_more": false,
    "total_count": 1,
    "url": "/v1/invoices/in_1UjjHGRrtpjlwLuHZxbJOzSE/lines"
  },
  "livemode": false,
  "metadata": {},
  "next_payment_attempt": null,
  "number": "CP7FSQGZ-0001",
  "on_behalf_of": null,
  "parent": {
    "quote_details": null,
    "subscription_details": {
      "metadata": {
        "folio_ref": "ps:00000000-0000-4000-8000-00000000e501"
      },
      "subscription": "sub_1UjjHHRrtpjlwLuHZvO8Sm6P"
    },
    "type": "subscription_details"
  },
  "payment_settings": {
    "default_mandate": null,
    "payment_method_options": {
      "acss_debit": null,
      "bancontact": null,
      "billie": null,
      "blik": null,
      "card": {
        "request_three_d_secure": "automatic"
      },
      "customer_balance": null,
      "konbini": null,
      "payto": null,
      "pix": null,
      "sepa_debit": null,
      "upi": null,
      "us_bank_account": null
    },
    "payment_method_types": null
  },
  "period_end": 1796578270,
  "period_start": 1796578270,
  "post_payment_credit_notes_amount": 0,
  "pre_payment_credit_notes_amount": 0,
  "receipt_number": null,
  "rendering": null,
  "shipping_cost": null,
  "shipping_details": null,
  "starting_balance": 0,
  "statement_descriptor": null,
  "status": "paid",
  "status_transitions": {
    "finalized_at": 1796578270,
    "marked_uncollectible_at": null,
    "paid_at": 1796578270,
    "voided_at": null
  },
  "subtotal": 499,
  "subtotal_excluding_tax": 499,
  "test_clock": null,
  "total": 499,
  "total_discount_amounts": [],
  "total_excluding_tax": 499,
  "total_pretax_credit_amounts": [],
  "total_taxes": [],
  "webhooks_delivered_at": 1796578270
}
```

### E5.7 — Invoice payments list — the fallback for a payment intent id

- Request: `GET /v1/invoice_payments?invoice=in_1UjjHGRrtpjlwLuHZxbJOzSE`
- Expected: (needed only for refunds)
- Status: 200
- Response:
```json
{
  "object": "list",
  "data": [
    {
      "id": "inpay_1UjjHIRrtpjlwLuH2Vttkk1C",
      "object": "invoice_payment",
      "amount_paid": 499,
      "amount_requested": 499,
      "created": 1796578270,
      "currency": "usd",
      "invoice": "in_1UjjHGRrtpjlwLuHZxbJOzSE",
      "is_default": true,
      "livemode": false,
      "payment": {
        "payment_intent": "pi_3UjjH9RrtpjlwLuH1JXRIDqb",
        "type": "payment_intent"
      },
      "status": "paid",
      "status_transitions": {
        "canceled_at": null,
        "paid_at": 1796578270
      }
    }
  ],
  "has_more": false,
  "url": "/v1/invoice_payments"
}
```

### E5.8 — Did the declined attempt leave another subscription behind?

- Request: `GET /v1/subscriptions?customer=cus_VlFmyklAfSwKFh&status=all&limit=10`
- Expected: Expect exactly 1 subscription for this customer (any status). >1 means retries create subscriptions → adoption rule matters
- Status: 403
- Response:
```json
{
  "error": {
    "code": "more_permissions_required",
    "message": "Permission denied. The provided key '[REDACTED KEY]' does not have the required permissions for this endpoint on account 'acct_1UjiUGRrtpjlwLuH'. Enabling Subscriptions Read ('subscription_read') permissions on this key would allow this request to continue. You can edit permissions at https://dashboard.stripe.com/b/acct_1UjiUGRrtpjlwLuH?destination=%2Ftest%2Fapikeys%2Fmk_1UjipeRrtpjlwLuHHKq8YM8a%2Fedit",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_PHVqdkFWfoCMHH",
    "type": "invalid_request_error"
  }
}
```

_`@subscriptionId` in `subscription-cancel.http` was the placeholder `REPLACE_WITH_SUB_ID_FROM_E5`; per the run rules it was replaced with `subscription` from the E5.4 response (`sub_1UjjHHRrtpjlwLuHZvO8Sm6P`)._

### E7.1 — Cancel at period end

- Request: `POST /v1/subscriptions/sub_1UjjHHRrtpjlwLuHZvO8Sm6P — `cancel_at_period_end=true``
- Expected: 200: "status": "active", "cancel_at_period_end": true. Event expected: customer.subscription.updated
- Status: 403
- Response:
```json
{
  "error": {
    "code": "more_permissions_required",
    "message": "Permission denied. The provided key '[REDACTED KEY]' does not have the required permissions for this endpoint on account 'acct_1UjiUGRrtpjlwLuH'. Enabling Subscriptions Write ('subscription_write') permissions on this key would allow this request to continue. You can edit permissions at https://dashboard.stripe.com/b/acct_1UjiUGRrtpjlwLuH?destination=%2Ftest%2Fapikeys%2Fmk_1UjipeRrtpjlwLuHHKq8YM8a%2Fedit",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_g7gfHcS36QptRT",
    "type": "invalid_request_error"
  }
}
```

### E7.2 — Cancel now

- Request: `DELETE /v1/subscriptions/sub_1UjjHHRrtpjlwLuHZvO8Sm6P`
- Expected: 200: "status": "canceled", "canceled_at" set. Event expected: customer.subscription.deleted
- Status: 403
- Response:
```json
{
  "error": {
    "code": "more_permissions_required",
    "message": "Permission denied. The provided key '[REDACTED KEY]' does not have the required permissions for this endpoint on account 'acct_1UjiUGRrtpjlwLuH'. Enabling Subscriptions Write ('subscription_write') permissions on this key would allow this request to continue. You can edit permissions at https://dashboard.stripe.com/b/acct_1UjiUGRrtpjlwLuH?destination=%2Ftest%2Fapikeys%2Fmk_1UjipeRrtpjlwLuHHKq8YM8a%2Fedit",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_MGzV9ZyGN1JX5U",
    "type": "invalid_request_error"
  }
}
```

### E7.3 — Cancel again

- Request: `DELETE /v1/subscriptions/sub_1UjjHHRrtpjlwLuHZvO8Sm6P`
- Expected: 400/404; record the body (the service may cancel an already-canceled subscription)
- Status: 403
- Response:
```json
{
  "error": {
    "code": "more_permissions_required",
    "message": "Permission denied. The provided key '[REDACTED KEY]' does not have the required permissions for this endpoint on account 'acct_1UjiUGRrtpjlwLuH'. Enabling Subscriptions Write ('subscription_write') permissions on this key would allow this request to continue. You can edit permissions at https://dashboard.stripe.com/b/acct_1UjiUGRrtpjlwLuH?destination=%2Ftest%2Fapikeys%2Fmk_1UjipeRrtpjlwLuHHKq8YM8a%2Fedit",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_ufGMgoxqtHWl1J",
    "type": "invalid_request_error"
  }
}
```

### E6.1 — checkout.session.completed — one payment-mode and one subscription-mode

- Request: `GET /v1/events?type=checkout.session.completed&limit=2`
- Expected: "id" evt_…, "api_version", data.object.client_reference_id, .metadata.folio_ref, .mode, .payment_status, .payment_intent (payment mode), .subscription (subscription mode), .amount_total, .currency
- Status: 200
- Response:
```json
{
  "object": "list",
  "data": [
    {
      "id": "evt_1UjjHKRrtpjlwLuHpx5OagIM",
      "object": "event",
      "api_version": "2026-11-18.endive",
      "created": 1796578273,
      "data": {
        "object": {
          "id": "cs_test_a0KAIxVWwQuy8GaG8zoRicrcoKoa8IfGsL3PtcpHqPGOv2XV53kuF8oBUp",
          "object": "checkout.session",
          "adaptive_pricing": {
            "enabled": true
          },
          "after_expiration": null,
          "allow_promotion_codes": null,
          "allowed_payment_method_types": null,
          "amount_subtotal": 499,
          "amount_total": 499,
          "automatic_tax": {
            "address_collection_precision": null,
            "enabled": false,
            "liability": null,
            "provider": null,
            "status": null
          },
          "billing_address_collection": null,
          "branding_settings": {
            "background_color": "#ffffff",
            "border_style": "rounded",
            "button_color": "#0074d4",
            "display_name": "",
            "font_family": "default",
            "icon": null,
            "logo": null
          },
          "cancel_url": "https://payments-lab-blue.vercel.app/checkout/return?url=/api/project/b7125caf-77ab-4965-81c5-4af62088dd06/payments/subscriptions/e5&back=/byop/projects/b7125caf-77ab-4965-81c5-4af62088dd06/stripe/storefront&provider=stripe",
          "client_reference_id": "ps:00000000-0000-4000-8000-00000000e501",
          "client_secret": null,
          "collected_information": {
            "business_name": null,
            "individual_name": null,
            "shipping_details": null
          },
          "consent": null,
          "consent_collection": null,
          "created": 1796578217,
          "currency": "usd",
          "currency_conversion": null,
          "custom_fields": [],
          "custom_text": {
            "after_submit": null,
            "shipping_address": null,
            "submit": null,
            "terms_of_service_acceptance": null
          },
          "customer": "cus_VlFmyklAfSwKFh",
          "customer_account": null,
          "customer_creation": "always",
          "customer_details": {
            "address": {
              "city": null,
              "country": "IN",
              "line1": null,
              "line2": null,
              "postal_code": null,
              "state": null
            },
            "business_name": null,
            "email": "[email]",
            "individual_name": null,
            "name": "Animesh Srivastava",
            "phone": null,
            "tax_exempt": "none",
            "tax_ids": []
          },
          "customer_email": "[email]",
          "discounts": [],
          "expires_at": 1796664617,
          "integration_identifier": null,
          "invoice": "in_1UjjHGRrtpjlwLuHZxbJOzSE",
          "invoice_creation": null,
          "livemode": false,
          "locale": null,
          "managed_payments": {
            "enabled": false
          },
          "marketing_attributions": null,
          "metadata": {
            "folio_ref": "ps:00000000-0000-4000-8000-00000000e501"
          },
          "mode": "subscription",
          "origin_context": null,
          "payment_intent": null,
          "payment_link": null,
          "payment_method_collection": "always",
          "payment_method_configuration_details": {
            "id": "pmc_1UjiUmRrtpjlwLuHtEVCc3rW",
            "parent": null
          },
          "payment_method_options": {
            "card": {
              "request_three_d_secure": "automatic"
            }
          },
          "payment_method_types": [
            "card",
            "link"
          ],
          "payment_status": "paid",
          "permissions": null,
          "phone_number_collection": {
            "enabled": false
          },
          "presentment_details": {
            "presentment_amount": 48249,
            "presentment_currency": "inr"
          },
          "recovered_from": null,
          "saved_payment_method_options": {
            "allow_redisplay_filters": [
              "always"
            ],
            "payment_method_remove": "disabled",
            "payment_method_save": null
          },
          "setup_intent": null,
          "shipping_address_collection": null,
          "shipping_cost": null,
          "shipping_options": [],
          "status": "complete",
          "submit_type": null,
          "subscription": "sub_1UjjHHRrtpjlwLuHZvO8Sm6P",
          "success_url": "https://payments-lab-blue.vercel.app/checkout/return?url=/api/project/b7125caf-77ab-4965-81c5-4af62088dd06/payments/subscriptions/e5&back=/byop/projects/b7125caf-77ab-4965-81c5-4af62088dd06/stripe/storefront&provider=stripe",
          "total_details": {
            "amount_discount": 0,
            "amount_shipping": 0,
            "amount_tax": 0
          },
          "ui_mode": "hosted_page",
          "url": null,
          "wallet_options": null
        }
      },
      "livemode": false,
      "pending_webhooks": 0,
      "request": {
        "id": null,
        "idempotency_key": null
      },
      "type": "checkout.session.completed"
    },
    {
      "id": "evt_1UjjFRRrtpjlwLuHQbIwTuV4",
      "object": "event",
      "api_version": "2026-11-18.endive",
      "created": 1796578156,
      "data": {
        "object": {
          "id": "cs_test_a0xdBilhzbd3nmHCQHrPlGftIvZusxtR08pjV4lbfReYNTbrkQhcfL3dpc",
          "object": "checkout.session",
          "adaptive_pricing": {
            "enabled": true
          },
          "after_expiration": null,
          "allow_promotion_codes": null,
          "allowed_payment_method_types": null,
          "amount_subtotal": 737,
          "amount_total": 737,
          "automatic_tax": {
            "address_collection_precision": null,
            "enabled": false,
            "liability": null,
            "provider": null,
            "status": null
          },
          "billing_address_collection": null,
          "branding_settings": {
            "background_color": "#ffffff",
            "border_style": "rounded",
            "button_color": "#0074d4",
            "display_name": "",
            "font_family": "default",
            "icon": null,
            "logo": null
          },
          "cancel_url": "https://payments-lab-blue.vercel.app/checkout/return?url=/api/project/b7125caf-77ab-4965-81c5-4af62088dd06/payments/orders/e4&back=/byop/projects/b7125caf-77ab-4965-81c5-4af62088dd06/stripe/storefront&provider=stripe",
          "client_reference_id": "po:00000000-0000-4000-8000-00000000e401",
          "client_secret": null,
          "collected_information": {
            "business_name": null,
            "individual_name": null,
            "shipping_details": null
          },
          "consent": null,
          "consent_collection": null,
          "created": 1796578052,
          "currency": "usd",
          "currency_conversion": null,
… (truncated, 313 lines total)
```

### E6.2 — invoice.paid

- Request: `GET /v1/events?type=invoice.paid&limit=1`
- Expected: parent.subscription_details.subscription and .metadata.folio_ref, amount_paid, currency, lines.data[0].period, and whether "payments" is included in the event payload
- Status: 200
- Response:
```json
{
  "object": "list",
  "data": [
    {
      "id": "evt_1UjjHJRrtpjlwLuHF7zaodny",
      "object": "event",
      "api_version": "2026-11-18.endive",
      "created": 1796578272,
      "data": {
        "object": {
          "id": "in_1UjjHGRrtpjlwLuHZxbJOzSE",
          "object": "invoice",
          "account_country": "US",
          "account_name": null,
          "account_tax_ids": null,
          "amount_due": 499,
          "amount_overpaid": 0,
          "amount_paid": 499,
          "amount_remaining": 0,
          "amount_shipping": 0,
          "application": null,
          "attempt_count": 0,
          "attempted": true,
          "auto_advance": false,
          "automatic_tax": {
            "disabled_reason": null,
            "enabled": false,
            "liability": null,
            "provider": null,
            "status": null
          },
          "automatically_finalizes_at": null,
          "billing_reason": "subscription_create",
          "collection_method": "charge_automatically",
          "created": 1796578270,
          "currency": "usd",
          "custom_fields": null,
          "customer": "cus_VlFmyklAfSwKFh",
          "customer_account": null,
          "customer_address": {
            "city": null,
            "country": "IN",
            "line1": null,
            "line2": null,
            "postal_code": null,
            "state": null
          },
          "customer_email": "[email]",
          "customer_name": "Animesh Srivastava",
          "customer_phone": null,
          "customer_shipping": null,
          "customer_tax_exempt": "none",
          "customer_tax_ids": [],
          "default_payment_method": null,
          "default_source": null,
          "default_tax_rates": [],
          "description": null,
          "discounts": [],
          "due_date": null,
          "effective_at": 1796578270,
          "ending_balance": 0,
          "footer": null,
          "from_invoice": null,
          "hosted_invoice_url": "https://invoice.stripe.com/i/acct_1UjiUGRrtpjlwLuH/test_YWNjdF8xVWppVUdScnRwamx3THVILF9WbEZtTkVlVEZEdDZBcFBmcHNLMnpSNVFKWGJQWjlNLDE4NzExOTA3Mw0200eOawqbnP?s=ap",
          "invoice_pdf": "https://pay.stripe.com/invoice/acct_1UjiUGRrtpjlwLuH/test_YWNjdF8xVWppVUdScnRwamx3THVILF9WbEZtTkVlVEZEdDZBcFBmcHNLMnpSNVFKWGJQWjlNLDE4NzExOTA3Mw0200eOawqbnP/pdf?s=ap",
          "issuer": {
            "type": "self"
          },
          "last_finalization_error": null,
          "latest_revision": null,
          "lines": {
            "object": "list",
            "data": [
              {
                "id": "il_1UjjHGRrtpjlwLuHvrPzZxYV",
                "object": "line_item",
                "amount": 499,
                "currency": "usd",
                "description": "1 \u00d7 Folio E5 Premium Monthly (at $4.99 / month)",
                "discount_amounts": [],
                "discountable": true,
                "discounts": [],
                "invoice": "in_1UjjHGRrtpjlwLuHZxbJOzSE",
                "livemode": false,
                "metadata": {
                  "folio_ref": "ps:00000000-0000-4000-8000-00000000e501"
                },
                "parent": {
                  "invoice_item_details": null,
                  "subscription_item_details": {
                    "invoice_item": null,
                    "proration": false,
                    "proration_details": {
                      "credited_items": null
                    },
                    "subscription": "sub_1UjjHHRrtpjlwLuHZvO8Sm6P",
                    "subscription_item": "si_VlFmsRzgt25ta7"
                  },
                  "type": "subscription_item_details"
                },
                "period": {
                  "end": 1799256670,
                  "start": 1796578270
                },
                "pretax_credit_amounts": [],
                "pricing": {
                  "price_details": {
                    "price": "price_1UjjGNRrtpjlwLuHIYOpkgzQ",
                    "product": "prod_VlFlhUaX4zMxhv"
                  },
                  "type": "price_details",
                  "unit_amount_decimal": "499"
                },
                "quantity": 1,
                "quantity_decimal": "1",
                "subtotal": 499,
                "taxes": []
              }
            ],
            "has_more": false,
            "total_count": 1,
            "url": "/v1/invoices/in_1UjjHGRrtpjlwLuHZxbJOzSE/lines"
          },
          "livemode": false,
          "metadata": {},
          "next_payment_attempt": null,
          "number": "CP7FSQGZ-0001",
          "on_behalf_of": null,
          "parent": {
            "quote_details": null,
            "subscription_details": {
              "metadata": {
                "folio_ref": "ps:00000000-0000-4000-8000-00000000e501"
              },
              "subscription": "sub_1UjjHHRrtpjlwLuHZvO8Sm6P"
            },
            "type": "subscription_details"
          },
          "payment_settings": {
            "default_mandate": null,
            "payment_method_options": {
              "acss_debit": null,
              "bancontact": null,
              "billie": null,
              "blik": null,
              "card": {
                "request_three_d_secure": "automatic"
              },
              "customer_balance": null,
              "konbini": null,
              "payto": null,
              "pix": null,
              "sepa_debit": null,
              "upi": null,
              "us_bank_account": null
            },
            "payment_method_types": null
          },
          "period_end": 1796578270,
          "period_start": 1796578270,
          "post_payment_credit_notes_amount": 0,
          "pre_payment_credit_notes_amount": 0,
          "receipt_number": null,
          "rendering": null,
          "shipping_cost": null,
          "shipping_details": null,
          "starting_balance": 0,
          "statement_descriptor": null,
          "status": "paid",
          "status_transitions": {
            "finalized_at": 1796578270,
            "marked_uncollectible_at": null,
            "paid_at": 1796578270,
            "voided_at": null
          },
          "subtotal": 499,
          "subtotal_excluding_tax": 499,
          "test_clock": null,
          "total": 499,
          "total_discount_amounts": [],
          "total_excluding_tax": 499,
          "total_pretax_credit_amounts": [],
          "total_taxes": [],
          "webhooks_delivered_at": 1796578270
        }
      },
      "livemode": false,
      "pending_webhooks": 0,
      "request": {
        "id": null,
        "idempotency_key": "6fc4c2d1-f2ed-4610-8e84-33f063c94aad"
      },
      "type": "invoice.paid"
    }
  ],
  "has_more": true,
  "url": "/v1/events"
}
```

### E6.3 — customer.subscription.updated / deleted

- Request: `GET /v1/events?types[]=customer.subscription.updated&types[]=customer.subscription.deleted&limit=5`
- Expected: data.object.status, .metadata.folio_ref, .cancel_at_period_end, data.previous_attributes
- Status: 200
- Response:
```json
{
  "object": "list",
  "data": [],
  "has_more": false,
  "url": "/v1/events"
}
```

### E8.1 — Create

- Request: `POST /v1/prices — `currency=eur&unit_amount=900&recurring[interval]=year&product_data[name]=Folio%20E8%20Yearly&nickname=Folio%20E8%20Yearly&metadata[folio_kind]=subscription_plan` (Idempotency-Key: folio:plan:e8:create)`
- Expected: "id": "price_…", "product": "prod_…", "active": true
- Status: 200
- Response:
```json
{
  "id": "price_1UjjJ6RrtpjlwLuHzYAkGxwH",
  "object": "price",
  "active": true,
  "billing_scheme": "per_unit",
  "created": 1796578384,
  "currency": "eur",
  "custom_unit_amount": null,
  "livemode": false,
  "lookup_key": null,
  "metadata": {
    "folio_kind": "subscription_plan"
  },
  "nickname": "Folio E8 Yearly",
  "product": "prod_VlFoSBtMdhDO2A",
  "recurring": {
    "interval": "year",
    "interval_count": 1,
    "meter": null,
    "trial_period_days": null,
    "usage_type": "licensed"
  },
  "tax_behavior": "unspecified",
  "tiers_mode": null,
  "transform_quantity": null,
  "type": "recurring",
  "unit_amount": 900,
  "unit_amount_decimal": "900"
}
```

### E8.2 — Rename = rename the product

- Request: `POST /v1/products/prod_VlFoSBtMdhDO2A — `name=Folio%20E8%20Yearly%20(renamed)``
- Expected: 200 "name": "Folio E8 Yearly (renamed)"
- Status: 200
- Response:
```json
{
  "id": "prod_VlFoSBtMdhDO2A",
  "object": "product",
  "active": true,
  "attributes": [],
  "created": 1796578384,
  "default_price": "price_1UjjJ6RrtpjlwLuHzYAkGxwH",
  "description": null,
  "images": [],
  "livemode": false,
  "marketing_features": [],
  "metadata": {},
  "name": "Folio E8 Yearly (renamed)",
  "package_dimensions": null,
  "shippable": null,
  "statement_descriptor": null,
  "tax_code": null,
  "tax_details": null,
  "type": "service",
  "unit_label": null,
  "updated": 1796578385,
  "url": null
}
```

### E8.3 — Disable

- Request: `POST /v1/prices/price_1UjjJ6RrtpjlwLuHzYAkGxwH — `active=false``
- Expected: "active": false
- Status: 400
- Response:
```json
{
  "error": {
    "message": "This price cannot be archived because it is the default price of its product.",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_3zomKiq6Ghpa1X",
    "type": "invalid_request_error"
  }
}
```

### E8.4 — Re-enable

- Request: `POST /v1/prices/price_1UjjJ6RrtpjlwLuHzYAkGxwH — `active=true``
- Expected: "active": true
- Status: 200
- Response:
```json
{
  "id": "price_1UjjJ6RrtpjlwLuHzYAkGxwH",
  "object": "price",
  "active": true,
  "billing_scheme": "per_unit",
  "created": 1796578384,
  "currency": "eur",
  "custom_unit_amount": null,
  "livemode": false,
  "lookup_key": null,
  "metadata": {
    "folio_kind": "subscription_plan"
  },
  "nickname": "Folio E8 Yearly",
  "product": "prod_VlFoSBtMdhDO2A",
  "recurring": {
    "interval": "year",
    "interval_count": 1,
    "meter": null,
    "trial_period_days": null,
    "usage_type": "licensed"
  },
  "tax_behavior": "unspecified",
  "tiers_mode": null,
  "transform_quantity": null,
  "type": "recurring",
  "unit_amount": 900,
  "unit_amount_decimal": "900"
}
```

### E8.5 — Try to change the amount

- Request: `POST /v1/prices/price_1UjjJ6RrtpjlwLuHzYAkGxwH — `unit_amount=1000``
- Expected: 400 (unit_amount is not updatable). Confirms "a new price is a new plan"
- Status: 400
- Response:
```json
{
  "error": {
    "code": "parameter_unknown",
    "doc_url": "https://stripe.com/docs/error-codes/parameter-unknown",
    "message": "Received unknown parameter: unit_amount",
    "param": "unit_amount",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_1CtyW1ERn5Fgnw",
    "type": "invalid_request_error"
  }
}
```

### E8.6 — Delete the price

- Request: `DELETE /v1/prices/price_1UjjJ6RrtpjlwLuHzYAkGxwH`
- Expected: 404 (no such route) — subscription_plan.delete stays false
- Status: 404
- Response:
```json
{
  "error": {
    "message": "Unrecognized request URL (DELETE: /v1/prices/price_1UjjJ6RrtpjlwLuHzYAkGxwH). Please see https://stripe.com/docs or we can help at https://support.stripe.com/.",
    "type": "invalid_request_error"
  }
}
```

### E8.7 — Delete the product while it has a price

- Request: `DELETE /v1/products/prod_VlFoSBtMdhDO2A`
- Expected: 400 ("only possible if it has no prices")
- Status: 400
- Response:
```json
{
  "error": {
    "message": "This product cannot be deleted because it has one or more user-created prices.",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_yHyCEljUqNnt6c",
    "type": "invalid_request_error"
  }
}
```

### E8.8 — Cleanup: deactivate again

- Request: `POST /v1/prices/price_1UjjJ6RrtpjlwLuHzYAkGxwH — `active=false``
- Expected: "active": false
- Status: 400
- Response:
```json
{
  "error": {
    "message": "This price cannot be archived because it is the default price of its product.",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_sail19ausiUM1F",
    "type": "invalid_request_error"
  }
}
```


## Summary

| Label | Status | Matches expectation? | One-line note |
|---|---|---|---|
| E1.1 | 200 | yes | 200 list shape as expected |
| E1.2 | 401 | yes | 401 invalid_request_error "Invalid API Key provided" |
| E1.3 | SKIPPED | skipped | variable not set |
| E1.4 | SKIPPED | skipped | variable not set |
| E2.1 | 200 | yes | 200, secret whsec_ present |
| E2.2 | 200 | yes | 200 deleted:true |
| E2.3 | 200 | yes | 200 price_… |
| E2.4 | 200 | yes | 200 with url |
| E2.5 | 403 | no | 403 — key lacks subscription_read (a "Write" grant does NOT include read) |
| E2.6 | 200 | yes | 200 list |
| E2.7 | 400 | no | 400 — cannot archive: it is the product's DEFAULT price (product_data-created prices become default) |
| E3.1 | 200 | yes | 200 we_…, whsec_ secret present, api_version + status enabled |
| E3.2 | 200 | yes | 200, listed without secret, has_more present |
| E3.3 | 200 | yes | 200, no secret on retrieve |
| E3.4 | 200 | yes | 200 disabled, events updated, no secret |
| E3.5 | 400 | yes | 400 parameter_unknown api_version (immutable) |
| E3.6 | 200 | yes | 200 deleted:true |
| E3.7 | 404 | yes | 404 resource_missing |
| E4.1 | 200 | yes | 200 after %26 fix: open/unpaid, payment_intent null, client_reference_id + folio_ref set |
| E4.2 | 200 | yes | 200 complete/paid, pi_…, amount_total 737 |
| E4.3 | 200 | yes | 200 succeeded, folio_ref on PI, latest_charge ch_… |
| E4.4 | 200 | yes | 2 PIs listed — only 1 for this session (the other is the earlier E2/E5-era PI); the decline+success retry reused the PI |
| E4.5 | 400 | yes | 400 idempotency_error as expected |
| E4.6 | 400 | yes | 400 amount_too_small invalid_request_error |
| E5.1 | 200 | yes | 200 price_… monthly |
| E5.2 | 200 | yes | 200 url + client_reference_id ps:… |
| E5.3 | 200 | yes | 200 — subscription is NULL before payment (like Dodo: adopt from first success event) |
| E5.4 | 200 | yes | 200 complete, sub_…, in_…, paid |
| E5.5 | 403 | no | 403 — subscription_read missing; period/status unreadable with this key |
| E5.6 | 200 | yes | 200 subscription_create, 499 usd, folio_ref under parent.subscription_details.metadata; NO "payments" field in the response |
| E5.7 | 200 | yes | 200 — invoice_payment gives payment.payment_intent (refund fallback works) |
| E5.8 | 403 | unclear | 403 — subscription_read missing; could not verify subscription count |
| E7.1 | 403 | no | 403 — subscription_write missing on this key |
| E7.2 | 403 | no | 403 — subscription_write missing |
| E7.3 | 403 | no | 403 — subscription_write missing |
| E6.1 | 200 | yes | 200 — both modes carry evt_ id, api_version, client_reference_id, folio_ref, mode, payment_status; payment-mode has payment_intent, sub-mode has subscription |
| E6.2 | 200 | yes | 200 — parent.subscription_details.{subscription,metadata.folio_ref}, amount_paid, period; no "payments" in payload |
| E6.3 | 200 | unclear | 200 empty list — the E7 cancels failed (403), so no updated/deleted events exist |
| E8.1 | 200 | yes | 200 price_…/prod_… active |
| E8.2 | 200 | yes | 200 renamed |
| E8.3 | 400 | no | 400 — cannot archive default price (same as E2.7) |
| E8.4 | 200 | yes | 200 active:true (re-enable works) |
| E8.5 | 400 | yes | 400 parameter_unknown unit_amount |
| E8.6 | 404 | yes | 404 Unrecognized request URL |
| E8.7 | 400 | yes | 400 — product has user-created prices |
| E8.8 | 400 | no | 400 — cannot archive default price (cleanup not possible) |

## Re-run — 2026-12-06 (key now has Subscriptions: Read + Write; Customers: not specified — none of these requests needed it)

### E2.4 — Checkout session (Checkout Sessions: Write)

- Request: `POST /v1/checkout/sessions — `mode=subscription&line_items[0][price]=price_1Ujj8XRrtpjlwLuHZOqJTFmn&line_items[0][quantity]=1&success_url=https://example.com/ok&cancel_url=https://example.com/cancel``
- Expected: 200 with "url". 403 here = Checkout needs more (e.g. Customers)
- Status: 200
- Response:
```json
{
  "id": "cs_test_a0AksxBEKskxk00p6SdTQLnzWw2NqaUhDT6NCaNKg3PwNt7uRMbD8NqwBb",
  "object": "checkout.session",
  "adaptive_pricing": {
    "enabled": true
  },
  "after_expiration": null,
  "allow_promotion_codes": null,
  "allowed_payment_method_types": null,
  "amount_subtotal": 500,
  "amount_total": 500,
  "automatic_tax": {
    "address_collection_precision": null,
    "enabled": false,
    "liability": null,
    "provider": null,
    "status": null
  },
  "billing_address_collection": null,
  "branding_settings": {
    "background_color": "#ffffff",
    "border_style": "rounded",
    "button_color": "#0074d4",
    "display_name": "",
    "font_family": "default",
    "icon": null,
    "logo": null
  },
  "cancel_url": "https://example.com/cancel",
  "client_reference_id": null,
  "client_secret": null,
  "collected_information": null,
  "consent": null,
  "consent_collection": null,
  "created": 1796623492,
  "currency": "usd",
  "currency_conversion": null,
  "custom_fields": [],
  "custom_text": {
    "after_submit": null,
    "shipping_address": null,
    "submit": null,
    "terms_of_service_acceptance": null
  },
  "customer": null,
  "customer_account": null,
  "customer_creation": "always",
  "customer_details": null,
  "customer_email": null,
  "discounts": [],
  "expires_at": 1796709892,
  "integration_identifier": null,
  "invoice": null,
  "invoice_creation": null,
  "livemode": false,
  "locale": null,
  "managed_payments": {
    "enabled": false
  },
  "marketing_attributions": null,
  "metadata": {},
  "mode": "subscription",
  "origin_context": null,
  "payment_intent": null,
  "payment_link": null,
  "payment_method_collection": "always",
  "payment_method_configuration_details": {
    "id": "pmc_1UjiUmRrtpjlwLuHtEVCc3rW",
    "parent": null
  },
  "payment_method_options": {
    "card": {
      "request_three_d_secure": "automatic"
    }
  },
  "payment_method_types": [
    "card",
    "klarna",
    "link",
    "cashapp",
    "amazon_pay"
  ],
  "payment_status": "unpaid",
  "permissions": null,
  "phone_number_collection": {
    "enabled": false
  },
  "recovered_from": null,
  "saved_payment_method_options": {
    "allow_redisplay_filters": [
      "always"
    ],
    "payment_method_remove": "disabled",
    "payment_method_save": null
  },
  "setup_intent": null,
  "shipping_address_collection": null,
  "shipping_cost": null,
  "shipping_options": [],
  "status": "open",
  "submit_type": null,
  "subscription": null,
  "success_url": "https://example.com/ok",
  "total_details": {
    "amount_discount": 0,
    "amount_shipping": 0,
    "amount_tax": 0
  },
  "ui_mode": "hosted_page",
  "url": "https://checkout.stripe.com/g/pay/cs_test_a0AksxBEKskxk00p6SdTQLnzWw2NqaUhDT6NCaNKg3PwNt7uRMbD8NqwBb#fidnandhYHdWcXxpYCc%2FJ2FgY2RwaXEnKSdicyc%2FNiknZHVsTmB8Jz8ndW5acWB2cVowNFBvbFBCV3dxdW9pcklwTVR2ZG9HYUpxfHBpaWFdSHRJU0JdS059U3A3ZGZMaVdzbVVAak49UmtJTnFATzNiSl1rRD1gdV1Icl1oVWxOc31iVXd2fTZOVTU1TlNCPDV0dkwnKSdjd2poVmB3c2B3Jz9xd3BgKSdnZGZuYndqcGthRmppancnPycmY2NjY2NjJyknaWR8anBxUXx1YCc%2FJ3Zsa2JpYFpscWBoJ3gl",
  "wallet_options": null
}
```

### E5.5 — The subscription — status mapping + period fields

- Request: `GET /v1/subscriptions/sub_1UjjHHRrtpjlwLuHZvO8Sm6P`
- Expected: "status": "active", "metadata.folio_ref", "items.data[0].current_period_start/end" set (and NO top-level current_period_end at this version)
- Status: 200
- Response:
```json
{
  "id": "sub_1UjjHHRrtpjlwLuHZvO8Sm6P",
  "object": "subscription",
  "application": null,
  "application_fee_percent": null,
  "automatic_tax": {
    "disabled_reason": null,
    "enabled": false,
    "liability": null
  },
  "billing_cycle_anchor": 1796578270,
  "billing_cycle_anchor_config": null,
  "billing_mode": {
    "flexible": {
      "proration_discounts": "included"
    },
    "type": "flexible",
    "updated_at": 1796578217
  },
  "billing_schedules": [],
  "billing_thresholds": null,
  "cancel_at": null,
  "cancel_at_period_end": false,
  "canceled_at": null,
  "cancellation_details": {
    "comment": null,
    "feedback": null,
    "feedback_option": null,
    "reason": null
  },
  "collection_method": "charge_automatically",
  "created": 1796578270,
  "currency": "usd",
  "customer": "cus_VlFmyklAfSwKFh",
  "customer_account": null,
  "days_until_due": null,
  "default_payment_method": "pm_1UjjHFRrtpjlwLuHDUxI8Ymh",
  "default_source": null,
  "description": null,
  "discounts": [],
  "ended_at": null,
  "invoice_settings": {
    "account_tax_ids": null,
    "custom_fields": null,
    "description": null,
    "footer": null,
    "issuer": {
      "type": "self"
    }
  },
  "items": {
    "object": "list",
    "data": [
      {
        "id": "si_VlFmsRzgt25ta7",
        "object": "subscription_item",
        "billing_thresholds": null,
        "created": 1796578270,
        "current_period_end": 1799256670,
        "current_period_start": 1796578270,
        "current_trial": null,
        "discounts": [],
        "metadata": {},
        "plan": {
          "id": "price_1UjjGNRrtpjlwLuHIYOpkgzQ",
          "object": "plan",
          "active": true,
          "amount": 499,
          "amount_decimal": "499",
          "billing_scheme": "per_unit",
          "created": 1796578215,
          "currency": "usd",
          "interval": "month",
          "interval_count": 1,
          "livemode": false,
          "metadata": {
            "folio_kind": "subscription_plan"
          },
          "meter": null,
          "nickname": null,
          "product": "prod_VlFlhUaX4zMxhv",
          "tiers_mode": null,
          "transform_usage": null,
          "trial_period_days": null,
          "usage_type": "licensed"
        },
        "price": {
          "id": "price_1UjjGNRrtpjlwLuHIYOpkgzQ",
          "object": "price",
          "active": true,
          "billing_scheme": "per_unit",
          "created": 1796578215,
          "currency": "usd",
          "custom_unit_amount": null,
          "livemode": false,
          "lookup_key": null,
          "metadata": {
            "folio_kind": "subscription_plan"
          },
          "nickname": null,
          "product": "prod_VlFlhUaX4zMxhv",
          "recurring": {
            "interval": "month",
            "interval_count": 1,
            "meter": null,
            "trial_period_days": null,
            "usage_type": "licensed"
          },
          "tax_behavior": "unspecified",
          "tiers_mode": null,
          "transform_quantity": null,
          "type": "recurring",
          "unit_amount": 499,
          "unit_amount_decimal": "499"
        },
        "quantity": 1,
        "subscription": "sub_1UjjHHRrtpjlwLuHZvO8Sm6P",
        "tax_rates": []
      }
    ],
    "has_more": false,
    "total_count": 1,
    "url": "/v1/subscription_items?subscription=sub_1UjjHHRrtpjlwLuHZvO8Sm6P"
  },
  "latest_invoice": "in_1UjjHGRrtpjlwLuHZxbJOzSE",
  "livemode": false,
  "managed_payments": {
    "enabled": false
  },
  "metadata": {
    "folio_ref": "ps:00000000-0000-4000-8000-00000000e501"
  },
  "next_pending_invoice_item_invoice": null,
  "on_behalf_of": null,
  "pause_collection": null,
  "payment_settings": {
    "payment_method_options": {
      "acss_debit": null,
      "bancontact": null,
      "billie": null,
      "blik": null,
      "card": {
        "network": null,
        "request_three_d_secure": "automatic"
      },
      "customer_balance": null,
      "konbini": null,
      "payto": null,
      "pix": null,
      "sepa_debit": null,
      "upi": null,
      "us_bank_account": null
    },
    "payment_method_types": null,
    "save_default_payment_method": "off"
  },
  "pending_invoice_item_interval": null,
  "pending_setup_intent": null,
  "pending_update": null,
  "plan": {
    "id": "price_1UjjGNRrtpjlwLuHIYOpkgzQ",
    "object": "plan",
    "active": true,
    "amount": 499,
    "amount_decimal": "499",
    "billing_scheme": "per_unit",
    "created": 1796578215,
    "currency": "usd",
    "interval": "month",
    "interval_count": 1,
    "livemode": false,
    "metadata": {
      "folio_kind": "subscription_plan"
    },
    "meter": null,
    "nickname": null,
    "product": "prod_VlFlhUaX4zMxhv",
    "tiers_mode": null,
    "transform_usage": null,
    "trial_period_days": null,
    "usage_type": "licensed"
  },
  "presentment_details": {
    "presentment_currency": "inr"
  },
  "quantity": 1,
  "schedule": null,
  "start_date": 1796578270,
  "status": "active",
  "test_clock": null,
  "transfer_data": null,
  "trial_end": null,
  "trial_settings": {
    "end_behavior": {
      "billing_cycle_anchor": "now",
      "missing_payment_method": "create_invoice"
    }
  },
  "trial_start": null
}
```

### E5.8 — Did the declined attempt leave another subscription behind?

- Request: `GET /v1/subscriptions?customer=cus_VlFmyklAfSwKFh&status=all&limit=10`
- Expected: Expect exactly 1 subscription for this customer (any status — "all" includes incomplete/incomplete_expired). >1 means retries create subscriptions → adoption rule matters
- Status: 200
- Response:
```json
{
  "object": "list",
  "data": [
    {
      "id": "sub_1UjjHHRrtpjlwLuHZvO8Sm6P",
      "object": "subscription",
      "application": null,
      "application_fee_percent": null,
      "automatic_tax": {
        "disabled_reason": null,
        "enabled": false,
        "liability": null
      },
      "billing_cycle_anchor": 1796578270,
      "billing_cycle_anchor_config": null,
      "billing_mode": {
        "flexible": {
          "proration_discounts": "included"
        },
        "type": "flexible",
        "updated_at": 1796578217
      },
      "billing_schedules": [],
      "billing_thresholds": null,
      "cancel_at": null,
      "cancel_at_period_end": false,
      "canceled_at": null,
      "cancellation_details": {
        "comment": null,
        "feedback": null,
        "feedback_option": null,
        "reason": null
      },
      "collection_method": "charge_automatically",
      "created": 1796578270,
      "currency": "usd",
      "customer": "cus_VlFmyklAfSwKFh",
      "customer_account": null,
      "days_until_due": null,
      "default_payment_method": "pm_1UjjHFRrtpjlwLuHDUxI8Ymh",
      "default_source": null,
      "description": null,
      "discounts": [],
      "ended_at": null,
      "invoice_settings": {
        "account_tax_ids": null,
        "custom_fields": null,
        "description": null,
        "footer": null,
        "issuer": {
          "type": "self"
        }
      },
      "items": {
        "object": "list",
        "data": [
          {
            "id": "si_VlFmsRzgt25ta7",
            "object": "subscription_item",
            "billing_thresholds": null,
            "created": 1796578270,
            "current_period_end": 1799256670,
            "current_period_start": 1796578270,
            "current_trial": null,
            "discounts": [],
            "metadata": {},
            "plan": {
              "id": "price_1UjjGNRrtpjlwLuHIYOpkgzQ",
              "object": "plan",
              "active": true,
              "amount": 499,
              "amount_decimal": "499",
              "billing_scheme": "per_unit",
              "created": 1796578215,
              "currency": "usd",
              "interval": "month",
              "interval_count": 1,
              "livemode": false,
              "metadata": {
                "folio_kind": "subscription_plan"
              },
              "meter": null,
              "nickname": null,
              "product": "prod_VlFlhUaX4zMxhv",
              "tiers_mode": null,
              "transform_usage": null,
              "trial_period_days": null,
              "usage_type": "licensed"
            },
            "price": {
              "id": "price_1UjjGNRrtpjlwLuHIYOpkgzQ",
              "object": "price",
              "active": true,
              "billing_scheme": "per_unit",
              "created": 1796578215,
              "currency": "usd",
              "custom_unit_amount": null,
              "livemode": false,
              "lookup_key": null,
              "metadata": {
                "folio_kind": "subscription_plan"
              },
              "nickname": null,
              "product": "prod_VlFlhUaX4zMxhv",
              "recurring": {
                "interval": "month",
                "interval_count": 1,
                "meter": null,
                "trial_period_days": null,
                "usage_type": "licensed"
              },
              "tax_behavior": "unspecified",
              "tiers_mode": null,
              "transform_quantity": null,
              "type": "recurring",
              "unit_amount": 499,
              "unit_amount_decimal": "499"
            },
            "quantity": 1,
            "subscription": "sub_1UjjHHRrtpjlwLuHZvO8Sm6P",
            "tax_rates": []
          }
        ],
        "has_more": false,
        "total_count": 1,
        "url": "/v1/subscription_items?subscription=sub_1UjjHHRrtpjlwLuHZvO8Sm6P"
      },
      "latest_invoice": "in_1UjjHGRrtpjlwLuHZxbJOzSE",
      "livemode": false,
      "managed_payments": {
        "enabled": false
      },
      "metadata": {
        "folio_ref": "ps:00000000-0000-4000-8000-00000000e501"
      },
      "next_pending_invoice_item_invoice": null,
      "on_behalf_of": null,
      "pause_collection": null,
      "payment_settings": {
        "payment_method_options": {
          "acss_debit": null,
          "bancontact": null,
          "billie": null,
          "blik": null,
          "card": {
            "network": null,
            "request_three_d_secure": "automatic"
          },
          "customer_balance": null,
          "konbini": null,
          "payto": null,
          "pix": null,
          "sepa_debit": null,
          "upi": null,
          "us_bank_account": null
        },
        "payment_method_types": null,
        "save_default_payment_method": "off"
      },
      "pending_invoice_item_interval": null,
      "pending_setup_intent": null,
      "pending_update": null,
      "plan": {
        "id": "price_1UjjGNRrtpjlwLuHIYOpkgzQ",
        "object": "plan",
        "active": true,
        "amount": 499,
        "amount_decimal": "499",
        "billing_scheme": "per_unit",
        "created": 1796578215,
        "currency": "usd",
        "interval": "month",
        "interval_count": 1,
        "livemode": false,
        "metadata": {
          "folio_kind": "subscription_plan"
        },
        "meter": null,
        "nickname": null,
        "product": "prod_VlFlhUaX4zMxhv",
        "tiers_mode": null,
        "transform_usage": null,
        "trial_period_days": null,
        "usage_type": "licensed"
      },
      "presentment_details": {
        "presentment_currency": "inr"
      },
      "quantity": 1,
      "schedule": null,
      "start_date": 1796578270,
      "status": "active",
      "test_clock": null,
      "transfer_data": null,
      "trial_end": null,
      "trial_settings": {
        "end_behavior": {
          "billing_cycle_anchor": "now",
          "missing_payment_method": "create_invoice"
        }
… (truncated, 207 lines total)
```

### E7.1 — Cancel at period end

- Request: `POST /v1/subscriptions/sub_1UjjHHRrtpjlwLuHZvO8Sm6P — `cancel_at_period_end=true``
- Expected: 200: "status": "active", "cancel_at_period_end": true. Event expected: customer.subscription.updated (status still active) → our mapping: subscription.activated, no change
- Status: 200
- Response:
```json
{
  "id": "sub_1UjjHHRrtpjlwLuHZvO8Sm6P",
  "object": "subscription",
  "application": null,
  "application_fee_percent": null,
  "automatic_tax": {
    "disabled_reason": null,
    "enabled": false,
    "liability": null
  },
  "billing_cycle_anchor": 1796578270,
  "billing_cycle_anchor_config": null,
  "billing_mode": {
    "flexible": {
      "proration_discounts": "included"
    },
    "type": "flexible",
    "updated_at": 1796578217
  },
  "billing_schedules": [],
  "billing_thresholds": null,
  "cancel_at": 1799256670,
  "cancel_at_period_end": true,
  "canceled_at": 1796623514,
  "cancellation_details": {
    "comment": null,
    "feedback": null,
    "feedback_option": null,
    "reason": "cancellation_requested"
  },
  "collection_method": "charge_automatically",
  "created": 1796578270,
  "currency": "usd",
  "customer": "cus_VlFmyklAfSwKFh",
  "customer_account": null,
  "days_until_due": null,
  "default_payment_method": "pm_1UjjHFRrtpjlwLuHDUxI8Ymh",
  "default_source": null,
  "description": null,
  "discounts": [],
  "ended_at": null,
  "invoice_settings": {
    "account_tax_ids": null,
    "custom_fields": null,
    "description": null,
    "footer": null,
    "issuer": {
      "type": "self"
    }
  },
  "items": {
    "object": "list",
    "data": [
      {
        "id": "si_VlFmsRzgt25ta7",
        "object": "subscription_item",
        "billing_thresholds": null,
        "created": 1796578270,
        "current_period_end": 1799256670,
        "current_period_start": 1796578270,
        "current_trial": null,
        "discounts": [],
        "metadata": {},
        "plan": {
          "id": "price_1UjjGNRrtpjlwLuHIYOpkgzQ",
          "object": "plan",
          "active": true,
          "amount": 499,
          "amount_decimal": "499",
          "billing_scheme": "per_unit",
          "created": 1796578215,
          "currency": "usd",
          "interval": "month",
          "interval_count": 1,
          "livemode": false,
          "metadata": {
            "folio_kind": "subscription_plan"
          },
          "meter": null,
          "nickname": null,
          "product": "prod_VlFlhUaX4zMxhv",
          "tiers_mode": null,
          "transform_usage": null,
          "trial_period_days": null,
          "usage_type": "licensed"
        },
        "price": {
          "id": "price_1UjjGNRrtpjlwLuHIYOpkgzQ",
          "object": "price",
          "active": true,
          "billing_scheme": "per_unit",
          "created": 1796578215,
          "currency": "usd",
          "custom_unit_amount": null,
          "livemode": false,
          "lookup_key": null,
          "metadata": {
            "folio_kind": "subscription_plan"
          },
          "nickname": null,
          "product": "prod_VlFlhUaX4zMxhv",
          "recurring": {
            "interval": "month",
            "interval_count": 1,
            "meter": null,
            "trial_period_days": null,
            "usage_type": "licensed"
          },
          "tax_behavior": "unspecified",
          "tiers_mode": null,
          "transform_quantity": null,
          "type": "recurring",
          "unit_amount": 499,
          "unit_amount_decimal": "499"
        },
        "quantity": 1,
        "subscription": "sub_1UjjHHRrtpjlwLuHZvO8Sm6P",
        "tax_rates": []
      }
    ],
    "has_more": false,
    "total_count": 1,
    "url": "/v1/subscription_items?subscription=sub_1UjjHHRrtpjlwLuHZvO8Sm6P"
  },
  "latest_invoice": "in_1UjjHGRrtpjlwLuHZxbJOzSE",
  "livemode": false,
  "managed_payments": {
    "enabled": false
  },
  "metadata": {
    "folio_ref": "ps:00000000-0000-4000-8000-00000000e501"
  },
  "next_pending_invoice_item_invoice": null,
  "on_behalf_of": null,
  "pause_collection": null,
  "payment_settings": {
    "payment_method_options": {
      "acss_debit": null,
      "bancontact": null,
      "billie": null,
      "blik": null,
      "card": {
        "network": null,
        "request_three_d_secure": "automatic"
      },
      "customer_balance": null,
      "konbini": null,
      "payto": null,
      "pix": null,
      "sepa_debit": null,
      "upi": null,
      "us_bank_account": null
    },
    "payment_method_types": null,
    "save_default_payment_method": "off"
  },
  "pending_invoice_item_interval": null,
  "pending_setup_intent": null,
  "pending_update": null,
  "plan": {
    "id": "price_1UjjGNRrtpjlwLuHIYOpkgzQ",
    "object": "plan",
    "active": true,
    "amount": 499,
    "amount_decimal": "499",
    "billing_scheme": "per_unit",
    "created": 1796578215,
    "currency": "usd",
    "interval": "month",
    "interval_count": 1,
    "livemode": false,
    "metadata": {
      "folio_kind": "subscription_plan"
    },
    "meter": null,
    "nickname": null,
    "product": "prod_VlFlhUaX4zMxhv",
    "tiers_mode": null,
    "transform_usage": null,
    "trial_period_days": null,
    "usage_type": "licensed"
  },
  "presentment_details": {
    "presentment_currency": "inr"
  },
  "quantity": 1,
  "schedule": null,
  "start_date": 1796578270,
  "status": "active",
  "test_clock": null,
  "transfer_data": null,
  "trial_end": null,
  "trial_settings": {
    "end_behavior": {
      "billing_cycle_anchor": "now",
      "missing_payment_method": "create_invoice"
    }
  },
  "trial_start": null
}
```

### E7.2 — Cancel now

- Request: `DELETE /v1/subscriptions/sub_1UjjHHRrtpjlwLuHZvO8Sm6P`
- Expected: 200: "status": "canceled", "canceled_at" set. Event expected: customer.subscription.deleted → subscription.cancelled ("already canceled" after our own cancel)
- Status: 200
- Response:
```json
{
  "id": "sub_1UjjHHRrtpjlwLuHZvO8Sm6P",
  "object": "subscription",
  "application": null,
  "application_fee_percent": null,
  "automatic_tax": {
    "disabled_reason": null,
    "enabled": false,
    "liability": null
  },
  "billing_cycle_anchor": 1796578270,
  "billing_cycle_anchor_config": null,
  "billing_mode": {
    "flexible": {
      "proration_discounts": "included"
    },
    "type": "flexible",
    "updated_at": 1796578217
  },
  "billing_schedules": [],
  "billing_thresholds": null,
  "cancel_at": null,
  "cancel_at_period_end": false,
  "canceled_at": 1796623514,
  "cancellation_details": {
    "comment": null,
    "feedback": null,
    "feedback_option": null,
    "reason": "cancellation_requested"
  },
  "collection_method": "charge_automatically",
  "created": 1796578270,
  "currency": "usd",
  "customer": "cus_VlFmyklAfSwKFh",
  "customer_account": null,
  "days_until_due": null,
  "default_payment_method": "pm_1UjjHFRrtpjlwLuHDUxI8Ymh",
  "default_source": null,
  "description": null,
  "discounts": [],
  "ended_at": 1796623516,
  "invoice_settings": {
    "account_tax_ids": null,
    "custom_fields": null,
    "description": null,
    "footer": null,
    "issuer": {
      "type": "self"
    }
  },
  "items": {
    "object": "list",
    "data": [
      {
        "id": "si_VlFmsRzgt25ta7",
        "object": "subscription_item",
        "billing_thresholds": null,
        "created": 1796578270,
        "current_period_end": 1799256670,
        "current_period_start": 1796578270,
        "current_trial": null,
        "discounts": [],
        "metadata": {},
        "plan": {
          "id": "price_1UjjGNRrtpjlwLuHIYOpkgzQ",
          "object": "plan",
          "active": true,
          "amount": 499,
          "amount_decimal": "499",
          "billing_scheme": "per_unit",
          "created": 1796578215,
          "currency": "usd",
          "interval": "month",
          "interval_count": 1,
          "livemode": false,
          "metadata": {
            "folio_kind": "subscription_plan"
          },
          "meter": null,
          "nickname": null,
          "product": "prod_VlFlhUaX4zMxhv",
          "tiers_mode": null,
          "transform_usage": null,
          "trial_period_days": null,
          "usage_type": "licensed"
        },
        "price": {
          "id": "price_1UjjGNRrtpjlwLuHIYOpkgzQ",
          "object": "price",
          "active": true,
          "billing_scheme": "per_unit",
          "created": 1796578215,
          "currency": "usd",
          "custom_unit_amount": null,
          "livemode": false,
          "lookup_key": null,
          "metadata": {
            "folio_kind": "subscription_plan"
          },
          "nickname": null,
          "product": "prod_VlFlhUaX4zMxhv",
          "recurring": {
            "interval": "month",
            "interval_count": 1,
            "meter": null,
            "trial_period_days": null,
            "usage_type": "licensed"
          },
          "tax_behavior": "unspecified",
          "tiers_mode": null,
          "transform_quantity": null,
          "type": "recurring",
          "unit_amount": 499,
          "unit_amount_decimal": "499"
        },
        "quantity": 1,
        "subscription": "sub_1UjjHHRrtpjlwLuHZvO8Sm6P",
        "tax_rates": []
      }
    ],
    "has_more": false,
    "total_count": 1,
    "url": "/v1/subscription_items?subscription=sub_1UjjHHRrtpjlwLuHZvO8Sm6P"
  },
  "latest_invoice": "in_1UjjHGRrtpjlwLuHZxbJOzSE",
  "livemode": false,
  "managed_payments": {
    "enabled": false
  },
  "metadata": {
    "folio_ref": "ps:00000000-0000-4000-8000-00000000e501"
  },
  "next_pending_invoice_item_invoice": null,
  "on_behalf_of": null,
  "pause_collection": null,
  "payment_settings": {
    "payment_method_options": {
      "acss_debit": null,
      "bancontact": null,
      "billie": null,
      "blik": null,
      "card": {
        "network": null,
        "request_three_d_secure": "automatic"
      },
      "customer_balance": null,
      "konbini": null,
      "payto": null,
      "pix": null,
      "sepa_debit": null,
      "upi": null,
      "us_bank_account": null
    },
    "payment_method_types": null,
    "save_default_payment_method": "off"
  },
  "pending_invoice_item_interval": null,
  "pending_setup_intent": null,
  "pending_update": null,
  "plan": {
    "id": "price_1UjjGNRrtpjlwLuHIYOpkgzQ",
    "object": "plan",
    "active": true,
    "amount": 499,
    "amount_decimal": "499",
    "billing_scheme": "per_unit",
    "created": 1796578215,
    "currency": "usd",
    "interval": "month",
    "interval_count": 1,
    "livemode": false,
    "metadata": {
      "folio_kind": "subscription_plan"
    },
    "meter": null,
    "nickname": null,
    "product": "prod_VlFlhUaX4zMxhv",
    "tiers_mode": null,
    "transform_usage": null,
    "trial_period_days": null,
    "usage_type": "licensed"
  },
  "presentment_details": {
    "presentment_currency": "inr"
  },
  "quantity": 1,
  "schedule": null,
  "start_date": 1796578270,
  "status": "canceled",
  "test_clock": null,
  "transfer_data": null,
  "trial_end": null,
  "trial_settings": {
    "end_behavior": {
      "billing_cycle_anchor": "now",
      "missing_payment_method": "create_invoice"
    }
  },
  "trial_start": null
}
```

### E7.3 — Cancel again

- Request: `DELETE /v1/subscriptions/sub_1UjjHHRrtpjlwLuHZvO8Sm6P`
- Expected: 400/404; record the body (the service may cancel an already-canceled subscription)
- Status: 404
- Response:
```json
{
  "error": {
    "code": "resource_missing",
    "doc_url": "https://stripe.com/docs/error-codes/resource-missing",
    "message": "No such subscription: 'sub_1UjjHHRrtpjlwLuHZvO8Sm6P'",
    "param": "id",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_NWgoSnR7aMLxnK",
    "type": "invalid_request_error"
  }
}
```

### E6.3 — customer.subscription.updated / deleted (after E7)

- Request: `GET /v1/events?types[]=customer.subscription.updated&types[]=customer.subscription.deleted&limit=5`
- Note: slept 30s after E7 before running, per instructions; fields trimmed per spec
- Expected: data.object.status, .metadata.folio_ref, .cancel_at_period_end, data.previous_attributes
- Status: 200
- Response:
```json
[
  {
    "id": "evt_1Ujv32RrtpjlwLuHKfY92ivV",
    "type": "customer.subscription.deleted",
    "created": 1796623516,
    "status": "canceled",
    "cancel_at_period_end": false,
    "metadata": {
      "folio_ref": "ps:00000000-0000-4000-8000-00000000e501"
    },
    "current_period": {
      "start": 1796578270,
      "end": 1799256670
    },
    "previous_attributes": null
  },
  {
    "id": "evt_1Ujv31RrtpjlwLuHYr7gnJpx",
    "type": "customer.subscription.updated",
    "created": 1796623515,
    "status": "active",
    "cancel_at_period_end": true,
    "metadata": {
      "folio_ref": "ps:00000000-0000-4000-8000-00000000e501"
    },
    "current_period": {
      "start": 1796578270,
      "end": 1799256670
    },
    "previous_attributes": {
      "cancel_at": null,
      "cancel_at_period_end": false,
      "canceled_at": null,
      "cancellation_details": {
        "reason": null
      }
    }
  }
]
```

### E9.1 — Design A, step 1: create the product on its own

- Request: `POST /v1/products — `name=Folio%20E9%20Monthly&metadata[folio_kind]=subscription_plan``
- Expected: 200 "id": "prod_…", "default_price": null
- Status: 200
- Response:
```json
{
  "id": "prod_VlRyy4UoioT4ir",
  "object": "product",
  "active": true,
  "attributes": [],
  "created": 1796623581,
  "default_price": null,
  "description": null,
  "images": [],
  "livemode": false,
  "marketing_features": [],
  "metadata": {
    "folio_kind": "subscription_plan"
  },
  "name": "Folio E9 Monthly",
  "package_dimensions": null,
  "shippable": null,
  "statement_descriptor": null,
  "tax_code": null,
  "tax_details": null,
  "type": "service",
  "unit_label": null,
  "updated": 1796623581,
  "url": null
}
```

### E9.2 — Design A, step 2: create the price ON that product (not via product_data)

- Request: `POST /v1/prices — `product=prod_VlRyy4UoioT4ir&currency=usd&unit_amount=499&recurring[interval]=month&metadata[folio_kind]=subscription_plan``
- Expected: 200 "id": "price_…"
- Status: 200
- Response:
```json
{
  "id": "price_1Ujv46RrtpjlwLuHK6z2j18z",
  "object": "price",
  "active": true,
  "billing_scheme": "per_unit",
  "created": 1796623582,
  "currency": "usd",
  "custom_unit_amount": null,
  "livemode": false,
  "lookup_key": null,
  "metadata": {
    "folio_kind": "subscription_plan"
  },
  "nickname": null,
  "product": "prod_VlRyy4UoioT4ir",
  "recurring": {
    "interval": "month",
    "interval_count": 1,
    "meter": null,
    "trial_period_days": null,
    "usage_type": "licensed"
  },
  "tax_behavior": "unspecified",
  "tiers_mode": null,
  "transform_quantity": null,
  "type": "recurring",
  "unit_amount": 499,
  "unit_amount_decimal": "499"
}
```

### E9.3 — Is the new price the product's default?

- Request: `GET /v1/products/prod_VlRyy4UoioT4ir`
- Expected: "default_price": null → it can be archived
- Status: 200
- Response:
```json
{
  "id": "prod_VlRyy4UoioT4ir",
  "object": "product",
  "active": true,
  "attributes": [],
  "created": 1796623581,
  "default_price": null,
  "description": null,
  "images": [],
  "livemode": false,
  "marketing_features": [],
  "metadata": {
    "folio_kind": "subscription_plan"
  },
  "name": "Folio E9 Monthly",
  "package_dimensions": null,
  "shippable": null,
  "statement_descriptor": null,
  "tax_code": null,
  "tax_details": null,
  "type": "service",
  "unit_label": null,
  "updated": 1796623581,
  "url": null
}
```

### E9.4 — Archive it

- Request: `POST /v1/prices/price_1Ujv46RrtpjlwLuHK6z2j18z — `active=false``
- Expected: 200 "active": false
- Status: 200
- Response:
```json
{
  "id": "price_1Ujv46RrtpjlwLuHK6z2j18z",
  "object": "price",
  "active": false,
  "billing_scheme": "per_unit",
  "created": 1796623582,
  "currency": "usd",
  "custom_unit_amount": null,
  "livemode": false,
  "lookup_key": null,
  "metadata": {
    "folio_kind": "subscription_plan"
  },
  "nickname": null,
  "product": "prod_VlRyy4UoioT4ir",
  "recurring": {
    "interval": "month",
    "interval_count": 1,
    "meter": null,
    "trial_period_days": null,
    "usage_type": "licensed"
  },
  "tax_behavior": "unspecified",
  "tiers_mode": null,
  "transform_quantity": null,
  "type": "recurring",
  "unit_amount": 499,
  "unit_amount_decimal": "499"
}
```

### E9.5 — A checkout with the archived price must be REJECTED (that's what "disable" promises)

- Request: `POST /v1/checkout/sessions — `mode=subscription&line_items[0][price]=price_1Ujv46RrtpjlwLuHK6z2j18z&line_items[0][quantity]=1&success_url=https://example.com/ok&cancel_url=https://example.com/cancel``
- Expected: 400; record the message
- Status: 400
- Response:
```json
{
  "error": {
    "message": "The price specified is inactive. This field only accepts active prices.",
    "param": "line_items[0][price]",
    "request_log_url": "https://dashboard.stripe.com/acct_1UjiUGRrtpjlwLuH/test/workbench/logs?object=req_jqM874sY8gDJ8M",
    "type": "invalid_request_error"
  }
}
```

### E9.6 — Re-enable

- Request: `POST /v1/prices/price_1Ujv46RrtpjlwLuHK6z2j18z — `active=true``
- Expected: 200 "active": true
- Status: 200
- Response:
```json
{
  "id": "price_1Ujv46RrtpjlwLuHK6z2j18z",
  "object": "price",
  "active": true,
  "billing_scheme": "per_unit",
  "created": 1796623582,
  "currency": "usd",
  "custom_unit_amount": null,
  "livemode": false,
  "lookup_key": null,
  "metadata": {
    "folio_kind": "subscription_plan"
  },
  "nickname": null,
  "product": "prod_VlRyy4UoioT4ir",
  "recurring": {
    "interval": "month",
    "interval_count": 1,
    "meter": null,
    "trial_period_days": null,
    "usage_type": "licensed"
  },
  "tax_behavior": "unspecified",
  "tiers_mode": null,
  "transform_quantity": null,
  "type": "recurring",
  "unit_amount": 499,
  "unit_amount_decimal": "499"
}
```

### E9.7 — Design B, step 1 (for prices that ARE a default, like E8's): unset the product's default price

- Request: `POST /v1/products/prod_VlFoSBtMdhDO2A — `default_price=``
- Expected: 200 "default_price": null. 400 here → Design B is impossible; Design A becomes mandatory
- Status: 200
- Response:
```json
{
  "id": "prod_VlFoSBtMdhDO2A",
  "object": "product",
  "active": true,
  "attributes": [],
  "created": 1796578384,
  "default_price": null,
  "description": null,
  "images": [],
  "livemode": false,
  "marketing_features": [],
  "metadata": {},
  "name": "Folio E8 Yearly (renamed)",
  "package_dimensions": null,
  "shippable": null,
  "statement_descriptor": null,
  "tax_code": null,
  "tax_details": null,
  "type": "service",
  "unit_label": null,
  "updated": 1796623587,
  "url": null
}
```

### E9.8 — Design B, step 2: archive the E8 price now

- Request: `POST /v1/prices/price_1UjjJ6RrtpjlwLuHzYAkGxwH — `active=false``
- Expected: 200 "active": false
- Status: 200
- Response:
```json
{
  "id": "price_1UjjJ6RrtpjlwLuHzYAkGxwH",
  "object": "price",
  "active": false,
  "billing_scheme": "per_unit",
  "created": 1796578384,
  "currency": "eur",
  "custom_unit_amount": null,
  "livemode": false,
  "lookup_key": null,
  "metadata": {
    "folio_kind": "subscription_plan"
  },
  "nickname": "Folio E8 Yearly",
  "product": "prod_VlFoSBtMdhDO2A",
  "recurring": {
    "interval": "year",
    "interval_count": 1,
    "meter": null,
    "trial_period_days": null,
    "usage_type": "licensed"
  },
  "tax_behavior": "unspecified",
  "tiers_mode": null,
  "transform_quantity": null,
  "type": "recurring",
  "unit_amount": 900,
  "unit_amount_decimal": "900"
}
```

### E9.9 — Cleanup: archive the E9 price again

- Request: `POST /v1/prices/price_1Ujv46RrtpjlwLuHK6z2j18z — `active=false``
- Expected: 200 "active": false
- Status: 200
- Response:
```json
{
  "id": "price_1Ujv46RrtpjlwLuHK6z2j18z",
  "object": "price",
  "active": false,
  "billing_scheme": "per_unit",
  "created": 1796623582,
  "currency": "usd",
  "custom_unit_amount": null,
  "livemode": false,
  "lookup_key": null,
  "metadata": {
    "folio_kind": "subscription_plan"
  },
  "nickname": null,
  "product": "prod_VlRyy4UoioT4ir",
  "recurring": {
    "interval": "month",
    "interval_count": 1,
    "meter": null,
    "trial_period_days": null,
    "usage_type": "licensed"
  },
  "tax_behavior": "unspecified",
  "tiers_mode": null,
  "transform_quantity": null,
  "type": "recurring",
  "unit_amount": 499,
  "unit_amount_decimal": "499"
}
```


### Re-run summary

| Label | Status | Matches expectation? | One-line note |
|---|---|---|---|
| E2.4 | 200 | yes | 200 — session created (first run also passed; confirms Checkout Sessions W is enough) |
| E5.5 | 200 | yes | 200 — active, folio_ref on the subscription, period ONLY on items.data[0] (no top-level current_period_end at this version) |
| E5.8 | 200 | yes | 200 — exactly 1 subscription for the customer; the declined attempt left nothing behind |
| E7.1 | 200 | yes | 200 — status stays active, cancel_at_period_end true (canceled_at also set immediately) |
| E7.2 | 200 | yes | 200 — status canceled, canceled_at set |
| E7.3 | 404 | yes | 404 resource_missing — a second cancel is "No such subscription", not 400 |
| E6.3 | 200 | yes | 200 — both events present: .updated (active, cancel_at_period_end true, previous_attributes shows the flip) and .deleted (canceled); folio_ref on both |
| E9.1 | 200 | yes | 200 — product created standalone, default_price null |
| E9.2 | 200 | yes | 200 — price attached to product (not product_data) |
| E9.3 | 200 | yes | 200 — default_price stays null → the price is NOT the default, archivable |
| E9.4 | 200 | yes | 200 — archived (Design A works) |
| E9.5 | 400 | yes | 400 "The price specified is inactive" — checkout rejects a disabled plan |
| E9.6 | 200 | yes | 200 — re-enabled |
| E9.7 | 200 | yes | 200 — default_price= unsets it (Design B is possible) |
| E9.8 | 200 | yes | 200 — the E8 price archived after unsetting the default |
| E9.9 | 200 | yes | 200 — cleanup done |
