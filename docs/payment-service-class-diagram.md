# Payment Service - Class Diagram

```mermaid
classDiagram
    %% Core Payment Provider Interface
    class PaymentProvider {
        <<interface>>
        +capabilities: ProviderCapabilities
        +createOneTimeCheckout(input): Promise~CheckoutStart~
        +ensureProduct(input): Promise~ProviderRef~
        +createSubscription(input): Promise~CheckoutStart~
        +cancelSubscription(ref, opts): Promise~void~
        +getPaymentStatus(ref): Promise~PaymentStatusResult~
        +getSubscriptionStatus(ref): Promise~SubscriptionStatusResult~
        +verifyClientConfirmation(c): boolean
        +parseWebhook(body, headers): NormalizedEvent
        +verifyCredentials(): Promise~boolean~
    }

    class BasePaymentProvider {
        <<abstract>>
        #capabilities: ProviderCapabilities
        +createOneTimeCheckout(input): Promise~CheckoutStart~
        +ensureProduct(input): Promise~ProviderRef~
        +createSubscription(input): Promise~CheckoutStart~
        +cancelSubscription(ref, opts): Promise~void~
        +getPaymentStatus(ref): Promise~PaymentStatusResult~
        +getSubscriptionStatus(ref): Promise~SubscriptionStatusResult~
        +verifyClientConfirmation(c): boolean
        +parseWebhook(body, headers): NormalizedEvent
        +verifyCredentials(): Promise~boolean~
        #doCreateOneTimeCheckout(input): Promise~CheckoutStart~*
        #doEnsureProduct(input): Promise~ProviderRef~*
        #doCreateSubscription(input): Promise~CheckoutStart~*
        #doCancelSubscription(ref, opts): Promise~void~*
        #doGetPaymentStatus(ref): Promise~PaymentStatusResult~*
        #doGetSubscriptionStatus(ref): Promise~SubscriptionStatusResult~*
        #doVerifyClientConfirmation(c): boolean*
        #doVerifyCredentials(): Promise~void~*
        #verifyWebhookSignature(body, headers): boolean*
        #toNormalizedEvent(payload, headers): NormalizedEvent*
    }

    class RazorpayProvider {
        +capabilities: ProviderCapabilities
        -razorpay: Razorpay
        -credentials: RazorpayCredentials
        -environment: PaymentEnvironment
        #doCreateOneTimeCheckout(input): Promise~CheckoutStart~
        #doEnsureProduct(input): Promise~ProviderRef~
        #doCreateSubscription(input): Promise~CheckoutStart~
        #doCancelSubscription(ref, opts): Promise~void~
        #doGetPaymentStatus(ref): Promise~PaymentStatusResult~
        #doGetSubscriptionStatus(ref): Promise~SubscriptionStatusResult~
        #doVerifyClientConfirmation(c): boolean
        #doVerifyCredentials(): Promise~void~
        #verifyWebhookSignature(body, headers): boolean
        #toNormalizedEvent(payload, headers): NormalizedEvent
    }

    PaymentProvider <|.. BasePaymentProvider
    BasePaymentProvider <|-- RazorpayProvider

    %% Service Layer
    class PaymentWebhookService {
        -providerEventDAO: ProviderEventDAO
        -platformPaymentService: PlatformPaymentService
        -projectPaymentService: ProjectPaymentService
        -paymentConnectionService: PaymentConnectionService
        +ingest(input): Promise~'processed' | 'duplicate'~
        +reprocess(eventId): Promise~void~
        +listEvents(options): Promise~PaginationResult~
        +getEvent(id): Promise~ProviderEvent~
    }

    class PlatformPaymentService {
        -planPriceDAO: PlatformPlanPriceDAO
        -subscriptionDAO: SubscriptionDAO
        -creditPurchaseDAO: AiCreditPurchaseDAO
        -paymentDAO: PaymentDAO
        -providerProductService: ProviderProductService
        +listPlanPrices(): Promise~PlatformPlanPrice[]~
        +getSelectionPreview(payerCountry): Promise~SelectionPreview~
        +listCreditPurchases(options): Promise~PaginationResult~
        +listSubscriptions(options): Promise~PaginationResult~
        +listPayments(options): Promise~PaginationResult~
        +startCreditPurchase(input): Promise~CheckoutResult~
        +startSubscription(input): Promise~CheckoutResult~
        +cancelSubscription(id, atCycleEnd): Promise~Subscription~
        +refreshCreditPurchase(id): Promise~AiCreditPurchase~
        +refreshSubscription(id): Promise~Subscription~
        +confirmCreditPurchase(id, confirmation): Promise~AiCreditPurchase~
        +confirmSubscription(id, confirmation): Promise~Subscription~
        +applyEvent(event): Promise~string~
    }

    class ProjectPaymentService {
        -projectDAO: ProjectDAO
        -offeringDAO: ProjectOfferingDAO
        -orderDAO: ProjectOrderDAO
        -subscriptionDAO: ProjectSubscriptionDAO
        -paymentConnectionService: PaymentConnectionService
        -providerProductService: ProviderProductService
        +listOfferings(projectId, pagination): Promise~PaginationResult~
        +listOrders(input): Promise~PaginationResult~
        +listSubscriptions(input): Promise~PaginationResult~
        +createOffering(projectId, data): Promise~ProjectOffering~
        +startOrder(projectId, input): Promise~CheckoutResult~
        +startSubscription(projectId, input): Promise~CheckoutResult~
        +cancelSubscription(projectId, id, atCycleEnd): Promise~ProjectSubscription~
        +refreshOrder(projectId, id): Promise~ProjectOrder~
        +refreshSubscription(projectId, id): Promise~ProjectSubscription~
        +confirmOrder(projectId, id, confirmation): Promise~ProjectOrder~
        +confirmSubscription(projectId, id, confirmation): Promise~ProjectSubscription~
        +applyEvent(event, connectionId): Promise~string~
    }

    class PaymentConnectionService {
        -paymentConnectionDAO: PaymentConnectionDAO
        -projectDAO: ProjectDAO
        +listForProject(projectId, pagination): Promise~PaginationResult~
        +getForProject(projectId, provider): Promise~PaymentConnection~
        +connect(input): Promise~PaymentConnection~
        +disconnect(projectId, connectionId): Promise~PaymentConnection~
        +getAdapter(connectionId, opts): Promise~AdapterResult~
    }

    class ProviderProductService {
        -providerProductDAO: ProviderProductDAO
        +ensure(input): Promise~string~
    }

    %% DAO Layer
    class ProviderEventDAO {
        +findById(id): Promise~ProviderEvent~
        +findByProviderEventId(provider, scope, eventId): Promise~ProviderEvent~
        +create(data): Promise~ProviderEvent~
        +markProcessed(id, note): Promise~ProviderEvent~
        +markFailed(id, error): Promise~ProviderEvent~
        +list(options): Promise~PaginationResult~
    }

    class PlatformPlanPriceDAO {
        +listActive(): Promise~PaginationResult~
        +findById(id): Promise~PlatformPlanPrice~
    }

    class SubscriptionDAO {
        +findById(id): Promise~Subscription~
        +findByIdWithPlanPrice(id): Promise~SubscriptionWithPlanPrice~
        +findByProviderSubscriptionId(ref): Promise~Subscription~
        +create(data): Promise~Subscription~
        +update(id, data): Promise~Subscription~
        +list(options): Promise~PaginationResult~
    }

    class AiCreditPurchaseDAO {
        +findById(id): Promise~AiCreditPurchase~
        +findByProviderOrderId(ref): Promise~AiCreditPurchase~
        +create(data): Promise~AiCreditPurchase~
        +update(id, data): Promise~AiCreditPurchase~
        +list(options): Promise~PaginationResult~
    }

    class PaymentDAO {
        +findById(id): Promise~Payment~
        +findByProviderPaymentId(ref): Promise~Payment~
        +existsForSubscription(subscriptionId): Promise~boolean~
        +create(data): Promise~Payment~
        +list(options): Promise~PaginationResult~
    }

    class PaymentConnectionDAO {
        +listByProject(projectId, options): Promise~PaginationResult~
        +findByProjectAndProvider(projectId, provider, env): Promise~PaymentConnection~
        +findById(id): Promise~PaymentConnection~
        +findWithCredentials(id): Promise~PaymentConnection~
        +upsert(data): Promise~PaymentConnection~
        +update(id, data): Promise~PaymentConnection~
    }

    class ProjectOfferingDAO {
        +listByProject(projectId, options): Promise~PaginationResult~
        +findById(id): Promise~ProjectOffering~
        +create(data): Promise~ProjectOffering~
    }

    class ProjectOrderDAO {
        +findById(id): Promise~ProjectOrder~
        +findByConnectionAndProviderOrderId(connectionId, ref): Promise~ProjectOrder~
        +create(data): Promise~ProjectOrder~
        +update(id, data): Promise~ProjectOrder~
        +list(options): Promise~PaginationResult~
    }

    class ProjectSubscriptionDAO {
        +findById(id): Promise~ProjectSubscription~
        +findByConnectionAndProviderSubscriptionId(connectionId, ref): Promise~ProjectSubscription~
        +create(data): Promise~ProjectSubscription~
        +update(id, data): Promise~ProjectSubscription~
        +list(options): Promise~PaginationResult~
    }

    class ProviderProductDAO {
        +findByRef(scope, provider, env, refType, refId): Promise~ProviderProduct~
        +create(data): Promise~ProviderProduct~
    }

    %% Relationships
    PaymentWebhookService --> ProviderEventDAO
    PaymentWebhookService --> PlatformPaymentService
    PaymentWebhookService --> ProjectPaymentService
    PaymentWebhookService --> PaymentConnectionService

    PlatformPaymentService --> PlatformPlanPriceDAO
    PlatformPaymentService --> SubscriptionDAO
    PlatformPaymentService --> AiCreditPurchaseDAO
    PlatformPaymentService --> PaymentDAO
    PlatformPaymentService --> ProviderProductService

    ProjectPaymentService --> ProjectDAO
    ProjectPaymentService --> ProjectOfferingDAO
    ProjectPaymentService --> ProjectOrderDAO
    ProjectPaymentService --> ProjectSubscriptionDAO
    ProjectPaymentService --> PaymentConnectionService
    ProjectPaymentService --> ProviderProductService

    PaymentConnectionService --> PaymentConnectionDAO
    PaymentConnectionService --> ProjectDAO

    ProviderProductService --> ProviderProductDAO
    ProviderProductService --> PaymentProvider

    PlatformPaymentService ..> PaymentProvider : uses
    ProjectPaymentService ..> PaymentProvider : uses
    PaymentConnectionService ..> PaymentProvider : creates
```

## Notes

- **PaymentProvider**: Interface defining the contract for all payment gateway adapters
- **BasePaymentProvider**: Abstract base class with common validation and error handling
- **RazorpayProvider**: Concrete implementation for Razorpay (other providers like Stripe, PayPal can be added)
- **Service Layer**: Business logic for platform and project payment flows
- **DAO Layer**: Data access objects for database operations
- **PaymentWebhookService**: Central webhook handler that routes events to appropriate services based on scope
