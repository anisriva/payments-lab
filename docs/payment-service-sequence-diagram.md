# Payment Service - Sequence Diagrams

## 1. Platform Flow - AI Credit Purchase (One-Time Payment)

```mermaid
sequenceDiagram
    participant Client
    participant API as API Route
    participant PlatformService as PlatformPaymentService
    participant CreditDAO as AiCreditPurchaseDAO
    participant Provider as RazorpayProvider
    participant Razorpay as Razorpay API
    participant PaymentDAO as PaymentDAO
    participant WebhookService as PaymentWebhookService
    participant EventDAO as ProviderEventDAO

    Note over Client, Razorpay: Step 1: Start Purchase
    Client->>API: POST /api/platform/payments/credit-purchases
    API->>PlatformService: startCreditPurchase(gateway, credits, kind)
    PlatformService->>PlatformService: validate credits
    PlatformService->>PlatformService: resolve provider (auto or specific)
    PlatformService->>CreditDAO: create(pending purchase)
    CreditDAO-->>PlatformService: AiCreditPurchase (pending)
    PlatformService->>Provider: createOneTimeCheckout(amount, description, receipt)
    Provider->>Razorpay: POST /orders
    Razorpay-->>Provider: order_id
    Provider-->>PlatformService: CheckoutInstruction (providerRef)
    PlatformService->>CreditDAO: update(providerOrderId)
    PlatformService-->>API: {recordId, provider, instruction}
    API-->>Client: checkout instruction

    Note over Client, Razorpay: Step 2: Client Completes Payment
    Client->>Razorpay: Open checkout modal
    Razorpay->>Client: Payment UI
    Client->>Razorpay: Submit payment
    Razorpay-->>Client: payment_id, signature
    Client->>API: POST /api/platform/payments/credit-purchases/{id}/confirm
    API->>PlatformService: confirmCreditPurchase(id, paymentId, signature)
    PlatformService->>Provider: verifyClientConfirmation(orderRef, paymentId, signature)
    Provider-->>PlatformService: valid/invalid
    PlatformService->>Provider: getPaymentStatus(orderRef)
    Provider->>Razorpay: GET /orders/{id}
    Razorpay-->>Provider: status
    Provider-->>PlatformService: PaymentStatusResult
    PlatformService->>PlatformService: applyPurchaseStatus(pending -> paid)
    PlatformService->>CreditDAO: update(status=paid, paidAt, providerPaymentId)
    PlatformService->>PaymentDAO: create(kind=one_time, amount, providerPaymentId)
    PaymentDAO-->>PlatformService: Payment record
    PlatformService-->>API: AiCreditPurchase (paid)
    API-->>Client: confirmation

    Note over Razorpay, EventDAO: Step 3: Webhook Processing (Async)
    Razorpay->>WebhookService: POST /api/webhooks/razorpay (payment.captured)
    WebhookService->>Provider: parseWebhook(rawBody, headers)
    Provider->>Provider: verifyWebhookSignature
    Provider-->>WebhookService: NormalizedEvent (payment.succeeded)
    WebhookService->>EventDAO: findByProviderEventId (dedupe)
    EventDAO-->>WebhookService: null or existing
    alt New event
        WebhookService->>EventDAO: create(providerEvent)
        WebhookService->>PlatformService: applyEvent(event)
        PlatformService->>CreditDAO: findByProviderOrderId(orderRef)
        CreditDAO-->>PlatformService: AiCreditPurchase
        PlatformService->>PlatformService: applyPurchaseStatus(pending -> paid)
        PlatformService->>CreditDAO: update(status=paid, paidAt)
        PlatformService->>PaymentDAO: create(kind=one_time, amount, providerPaymentId)
        PaymentDAO-->>PlatformService: Payment record
        PlatformService-->>WebhookService: "purchase {id} -> paid"
        WebhookService->>EventDAO: markProcessed(note)
    else Duplicate event
        WebhookService-->>Razorpay: "duplicate"
    end
```

## 2. Platform Flow - Subscription (Recurring Payment)

```mermaid
sequenceDiagram
    participant Client
    participant API as API Route
    participant PlatformService as PlatformPaymentService
    participant PlanDAO as PlatformPlanPriceDAO
    participant ProductService as ProviderProductService
    participant ProductDAO as ProviderProductDAO
    participant Provider as RazorpayProvider
    participant Razorpay as Razorpay API
    participant SubDAO as SubscriptionDAO
    participant PaymentDAO as PaymentDAO
    participant WebhookService as PaymentWebhookService
    participant EventDAO as ProviderEventDAO

    Note over Client, Razorpay: Step 1: Start Subscription
    Client->>API: POST /api/platform/payments/subscriptions
    API->>PlatformService: startSubscription(gateway, planPriceId)
    PlatformService->>PlanDAO: findById(planPriceId)
    PlanDAO-->>PlatformService: PlatformPlanPrice
    PlatformService->>PlatformService: resolve provider
    PlatformService->>ProductService: ensure(scope, provider, refType, refId, adapter, product)
    ProductService->>ProductDAO: findByRef (check existing)
    alt Product exists
        ProductDAO-->>ProductService: ProviderProduct
        ProductService-->>PlatformService: providerRef
    else Product doesn't exist
        ProductService->>Provider: ensureProduct(name, amount, interval)
        Provider->>Razorpay: POST /plans
        Razorpay-->>Provider: plan_id
        Provider-->>ProductService: {providerRef}
        ProductService->>ProductDAO: create(scope, provider, refType, refId, providerRef)
        ProductDAO-->>ProductService: ProviderProduct
        ProductService-->>PlatformService: providerRef
    end
    PlatformService->>SubDAO: create(pending subscription)
    SubDAO-->>PlatformService: Subscription (pending)
    PlatformService->>Provider: createSubscription(productRef, totalCycles, description)
    Provider->>Razorpay: POST /subscriptions
    Razorpay-->>Provider: subscription_id
    Provider-->>PlatformService: CheckoutInstruction (providerRef)
    PlatformService->>SubDAO: update(providerSubscriptionId)
    PlatformService-->>API: {recordId, provider, instruction}
    API-->>Client: checkout instruction

    Note over Client, Razorpay: Step 2: Client Completes Subscription
    Client->>Razorpay: Open checkout modal
    Razorpay->>Client: Payment UI
    Client->>Razorpay: Submit subscription
    Razorpay-->>Client: payment_id, signature
    Client->>API: POST /api/platform/payments/subscriptions/{id}/confirm
    API->>PlatformService: confirmSubscription(id, paymentId, signature)
    PlatformService->>Provider: verifyClientConfirmation(subscriptionRef, paymentId, signature)
    Provider-->>PlatformService: valid/invalid
    PlatformService->>Provider: getSubscriptionStatus(subscriptionRef)
    Provider->>Razorpay: GET /subscriptions/{id}
    Razorpay-->>Provider: status, currentPeriodStart, currentPeriodEnd
    Provider-->>PlatformService: SubscriptionStatusResult
    PlatformService->>SubDAO: update(status=active, currentPeriodStart, currentPeriodEnd)
    PlatformService-->>API: Subscription (active)
    API-->>Client: confirmation

    Note over Razorpay, PaymentDAO: Step 3: Subscription Renewal (Webhook)
    Razorpay->>WebhookService: POST /api/webhooks/razorpay (subscription.charged)
    WebhookService->>Provider: parseWebhook(rawBody, headers)
    Provider->>Provider: verifyWebhookSignature
    Provider-->>WebhookService: NormalizedEvent (subscription.charged)
    WebhookService->>EventDAO: findByProviderEventId (dedupe)
    EventDAO-->>WebhookService: null or existing
    alt New event
        WebhookService->>EventDAO: create(providerEvent)
        WebhookService->>PlatformService: applyEvent(event)
        PlatformService->>SubDAO: findByProviderSubscriptionId(subscriptionRef)
        SubDAO-->>PlatformService: Subscription
        PlatformService->>PaymentDAO: existsForSubscription(subscriptionId)
        PaymentDAO-->>PlatformService: hasPayments (boolean)
        alt New payment
            PlatformService->>PaymentDAO: findByProviderPaymentId(paymentId)
            PaymentDAO-->>PlatformService: null
            PlatformService->>PaymentDAO: create(kind=subscription_renewal, amount, providerPaymentId, subscriptionId)
            PaymentDAO-->>PlatformService: Payment record
        end
        PlatformService->>SubDAO: update(status=active, currentPeriodStart, currentPeriodEnd)
        PlatformService-->>WebhookService: "subscription {id} -> active (charged)"
        WebhookService->>EventDAO: markProcessed(note)
    else Duplicate event
        WebhookService-->>Razorpay: "duplicate"
    end
```

## 3. Project Flow - Order Purchase (BYOP)

```mermaid
sequenceDiagram
    participant Client
    participant API as API Route
    participant ProjectService as ProjectPaymentService
    participant OfferingDAO as ProjectOfferingDAO
    participant ConnectionService as PaymentConnectionService
    participant ConnectionDAO as PaymentConnectionDAO
    participant Provider as RazorpayProvider
    participant Razorpay as Razorpay API
    participant OrderDAO as ProjectOrderDAO
    participant WebhookService as PaymentWebhookService
    participant EventDAO as ProviderEventDAO

    Note over Client, Razorpay: Step 1: Start Order
    Client->>API: POST /api/project/{projectId}/payments/orders
    API->>ProjectService: startOrder(projectId, provider, offeringId, buyerEmail, amount)
    ProjectService->>OfferingDAO: findById(offeringId)
    OfferingDAO-->>ProjectService: ProjectOffering
    ProjectService->>ConnectionService: getForProject(projectId, provider)
    ConnectionService->>ConnectionDAO: findByProjectAndProvider
    ConnectionDAO-->>ConnectionService: PaymentConnection
    ConnectionService->>ConnectionService: getAdapter(connectionId, requireEnabled=true)
    ConnectionService->>ConnectionDAO: findWithCredentials(connectionId)
    ConnectionDAO-->>ConnectionService: PaymentConnection (with credentials)
    ConnectionService->>ConnectionService: decryptJson(credentialsEnc)
    ConnectionService->>Provider: createProvider(provider, credentials, environment)
    ConnectionService-->>ProjectService: {connection, adapter}
    ProjectService->>OrderDAO: create(pending order)
    OrderDAO-->>ProjectService: ProjectOrder (pending)
    ProjectService->>Provider: createOneTimeCheckout(amount, description, receipt, buyerEmail)
    Provider->>Razorpay: POST /orders
    Razorpay-->>Provider: order_id
    Provider-->>ProjectService: CheckoutInstruction (providerRef)
    ProjectService->>OrderDAO: update(providerOrderId)
    ProjectService-->>API: {recordId, instruction}
    API-->>Client: checkout instruction

    Note over Client, Razorpay: Step 2: Client Completes Payment
    Client->>Razorpay: Open checkout modal
    Razorpay->>Client: Payment UI
    Client->>Razorpay: Submit payment
    Razorpay-->>Client: payment_id, signature
    Client->>API: POST /api/project/{projectId}/payments/orders/{id}/confirm
    API->>ProjectService: confirmOrder(projectId, id, paymentId, signature)
    ProjectService->>OrderDAO: findById(id)
    OrderDAO-->>ProjectService: ProjectOrder
    ProjectService->>ConnectionService: getAdapter(connectionId, requireEnabled=false)
    ConnectionService-->>ProjectService: {connection, adapter}
    ProjectService->>Provider: verifyClientConfirmation(orderRef, paymentId, signature)
    Provider-->>ProjectService: valid/invalid
    ProjectService->>Provider: getPaymentStatus(orderRef)
    Provider->>Razorpay: GET /orders/{id}
    Razorpay-->>Provider: status
    Provider-->>ProjectService: PaymentStatusResult
    ProjectService->>OrderDAO: update(status=paid, paidAt, providerPaymentId)
    ProjectService-->>API: ProjectOrder (paid)
    API-->>Client: confirmation

    Note over Razorpay, EventDAO: Step 3: Webhook Processing (Async)
    Razorpay->>WebhookService: POST /api/webhooks/razorpay/{connectionId} (payment.captured)
    WebhookService->>ConnectionService: getAdapter(connectionId, requireEnabled=false)
    ConnectionService-->>WebhookService: {connection, adapter}
    WebhookService->>Provider: parseWebhook(rawBody, headers)
    Provider->>Provider: verifyWebhookSignature
    Provider-->>WebhookService: NormalizedEvent (payment.succeeded)
    WebhookService->>EventDAO: findByProviderEventId(provider, scope=connectionId, eventId)
    EventDAO-->>WebhookService: null or existing
    alt New event
        WebhookService->>EventDAO: create(providerEvent)
        WebhookService->>ProjectService: applyEvent(event, connectionId)
        ProjectService->>OrderDAO: findByConnectionAndProviderOrderId(connectionId, orderRef)
        OrderDAO-->>ProjectService: ProjectOrder
        ProjectService->>OrderDAO: update(status=paid, paidAt, providerPaymentId)
        ProjectService-->>WebhookService: "order {id} -> paid"
        WebhookService->>EventDAO: markProcessed(note)
    else Duplicate event
        WebhookService-->>Razorpay: "duplicate"
    end
```

## 4. Project Flow - Subscription (BYOP)

```mermaid
sequenceDiagram
    participant Client
    participant API as API Route
    participant ProjectService as ProjectPaymentService
    participant OfferingDAO as ProjectOfferingDAO
    participant ConnectionService as PaymentConnectionService
    participant ProductService as ProviderProductService
    participant ProductDAO as ProviderProductDAO
    participant Provider as RazorpayProvider
    participant Razorpay as Razorpay API
    participant SubDAO as ProjectSubscriptionDAO
    participant WebhookService as PaymentWebhookService
    participant EventDAO as ProviderEventDAO

    Note over Client, Razorpay: Step 1: Start Subscription
    Client->>API: POST /api/project/{projectId}/payments/subscriptions
    API->>ProjectService: startSubscription(projectId, provider, offeringId, buyerEmail)
    ProjectService->>OfferingDAO: findById(offeringId)
    OfferingDAO-->>ProjectService: ProjectOffering (recurring)
    ProjectService->>ConnectionService: getForProject(projectId, provider)
    ConnectionService-->>ProjectService: PaymentConnection
    ProjectService->>ConnectionService: getAdapter(connectionId, requireEnabled=true)
    ConnectionService-->>ProjectService: {connection, adapter}
    ProjectService->>ProductService: ensure(scope=connectionId, provider, refType=offering, refId, adapter, product)
    ProductService->>ProductDAO: findByRef
    alt Product exists
        ProductDAO-->>ProductService: ProviderProduct
        ProductService-->>ProjectService: providerRef
    else Product doesn't exist
        ProductService->>Provider: ensureProduct(name, amount, interval)
        Provider->>Razorpay: POST /plans
        Razorpay-->>Provider: plan_id
        Provider-->>ProductService: {providerRef}
        ProductService->>ProductDAO: create(scope, provider, refType, refId, providerRef)
        ProductDAO-->>ProductService: ProviderProduct
        ProductService-->>ProjectService: providerRef
    end
    ProjectService->>SubDAO: create(pending subscription)
    SubDAO-->>ProjectService: ProjectSubscription (pending)
    ProjectService->>Provider: createSubscription(productRef, totalCycles, description, buyerEmail)
    Provider->>Razorpay: POST /subscriptions
    Razorpay-->>Provider: subscription_id
    Provider-->>ProjectService: CheckoutInstruction (providerRef)
    ProjectService->>SubDAO: update(providerSubscriptionId)
    ProjectService-->>API: {recordId, instruction}
    API-->>Client: checkout instruction

    Note over Client, Razorpay: Step 2: Client Completes Subscription
    Client->>Razorpay: Open checkout modal
    Razorpay->>Client: Payment UI
    Client->>Razorpay: Submit subscription
    Razorpay-->>Client: payment_id, signature
    Client->>API: POST /api/project/{projectId}/payments/subscriptions/{id}/confirm
    API->>ProjectService: confirmSubscription(projectId, id, paymentId, signature)
    ProjectService->>SubDAO: findById(id)
    SubDAO-->>ProjectService: ProjectSubscription
    ProjectService->>ConnectionService: getAdapter(connectionId, requireEnabled=false)
    ConnectionService-->>ProjectService: {connection, adapter}
    ProjectService->>Provider: verifyClientConfirmation(subscriptionRef, paymentId, signature)
    Provider-->>ProjectService: valid/invalid
    ProjectService->>Provider: getSubscriptionStatus(subscriptionRef)
    Provider->>Razorpay: GET /subscriptions/{id}
    Razorpay-->>Provider: status, currentPeriodStart, currentPeriodEnd
    Provider-->>ProjectService: SubscriptionStatusResult
    ProjectService->>SubDAO: update(status=active, currentPeriodStart, currentPeriodEnd)
    ProjectService-->>API: ProjectSubscription (active)
    API-->>Client: confirmation

    Note over Razorpay, SubDAO: Step 3: Subscription Renewal (Webhook)
    Razorpay->>WebhookService: POST /api/webhooks/razorpay/{connectionId} (subscription.charged)
    WebhookService->>ConnectionService: getAdapter(connectionId, requireEnabled=false)
    ConnectionService-->>WebhookService: {connection, adapter}
    WebhookService->>Provider: parseWebhook(rawBody, headers)
    Provider->>Provider: verifyWebhookSignature
    Provider-->>WebhookService: NormalizedEvent (subscription.charged)
    WebhookService->>EventDAO: findByProviderEventId(provider, scope=connectionId, eventId)
    EventDAO-->>WebhookService: null or existing
    alt New event
        WebhookService->>EventDAO: create(providerEvent)
        WebhookService->>ProjectService: applyEvent(event, connectionId)
        ProjectService->>SubDAO: findByConnectionAndProviderSubscriptionId(connectionId, subscriptionRef)
        SubDAO-->>ProjectService: ProjectSubscription
        ProjectService->>SubDAO: update(status=active, currentPeriodStart, currentPeriodEnd)
        ProjectService-->>WebhookService: "subscription {id} -> active"
        WebhookService->>EventDAO: markProcessed(note)
    else Duplicate event
        WebhookService-->>Razorpay: "duplicate"
    end
```

## Key Money Flow Patterns

### Platform Flow
1. **Direct to Folio**: Payments go directly to Folio's payment gateway account
2. **Credit Purchase**: One-time payment for AI credits
3. **Subscription**: Recurring payments for platform plans
4. **Payment Record**: Central `Payment` table tracks all revenue

### Project Flow (BYOP)
1. **Creator's Gateway**: Payments go to creator's own payment gateway account
2. **Connection Management**: Creators connect their payment credentials via `PaymentConnection`
3. **Encrypted Credentials**: Payment gateway credentials are encrypted and stored
4. **Scope-based Routing**: Webhooks are routed to specific connections via `scope=connectionId`

### Webhook Processing
1. **Deduplication**: `ProviderEvent` table prevents duplicate processing
2. **Signature Verification**: All webhooks are verified before processing
3. **Idempotency**: Events can be reprocessed safely
4. **Async Processing**: Webhooks are processed independently of client confirmations

### Status Transitions
- **Payment**: pending → paid/failed
- **Subscription**: pending → active → halted/cancelled/completed
- **Transition Guards**: `canMovePayment` and `canMoveSubscription` ensure valid state changes
