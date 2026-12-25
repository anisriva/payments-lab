# Payment Service - Entity Relationship Diagram

```mermaid
erDiagram
    %% Platform (Folio gets paid)
    PlatformPlanPrice ||--o{ Subscription : "has"
    Subscription ||--o{ Payment : "generates"

    Subscription {
        uuid id PK
        uuid platformPlanPriceId FK
        enum provider
        enum environment
        string providerSubscriptionId UK
        enum status
        datetime currentPeriodStart
        datetime currentPeriodEnd
        boolean cancelAtCycleEnd
        datetime canceledAt
        string failureReason
        datetime createdAt
        datetime updatedAt
    }

    PlatformPlanPrice {
        uuid id PK
        string planKey UK
        string displayName
        enum interval
        int amountMinor
        string currencyCode
        boolean isActive
        datetime createdAt
        datetime updatedAt
    }

    AiCreditPurchase ||--o{ Payment : "generates"

    AiCreditPurchase {
        uuid id PK
        enum kind
        int credits
        int amountMinor
        string currencyCode
        enum provider
        enum environment
        string providerOrderId UK
        string providerPaymentId
        enum status
        string failureReason
        datetime paidAt
        datetime createdAt
        datetime updatedAt
    }

    Payment {
        uuid id PK
        enum kind
        enum provider
        enum environment
        string providerPaymentId UK
        int amountMinor
        string currencyCode
        uuid aiCreditPurchaseId FK
        uuid subscriptionId FK
        datetime createdAt
    }

    %% Provider Product Mapping
    ProviderProduct {
        uuid id PK
        string scope UK
        enum provider UK
        enum environment UK
        enum refType UK
        string refId UK
        string providerRef
        datetime createdAt
    }

    %% BYOP (creator gets paid)
    Project ||--o{ PaymentConnection : "has"
    Project ||--o{ ProjectOffering : "has"
    Project ||--o{ ProjectOrder : "has"
    Project ||--o{ ProjectSubscription : "has"

    Project {
        uuid id PK
        string name UK
        string countryCode
        datetime createdAt
    }

    PaymentConnection ||--o{ ProjectOrder : "processes"
    PaymentConnection ||--o{ ProjectSubscription : "processes"

    PaymentConnection {
        uuid id PK
        uuid projectId FK
        enum provider
        enum environment
        text credentialsEnc
        string displayHint
        boolean isEnabled
        datetime verifiedAt
        datetime createdAt
        datetime updatedAt
    }

    ProjectOffering ||--o{ ProjectOrder : "for"
    ProjectOffering ||--o{ ProjectSubscription : "for"

    ProjectOffering {
        uuid id PK
        uuid projectId FK
        string name
        enum priceType
        int amountMinor
        string currencyCode
        enum interval
        boolean isActive
        datetime createdAt
    }

    ProjectOrder {
        uuid id PK
        uuid projectId FK
        uuid connectionId FK
        uuid offeringId FK
        string buyerEmail
        int amountMinor
        string currencyCode
        enum provider
        enum environment
        string providerOrderId UK
        string providerPaymentId
        enum status
        string failureReason
        datetime paidAt
        datetime createdAt
        datetime updatedAt
    }

    ProjectSubscription {
        uuid id PK
        uuid projectId FK
        uuid connectionId FK
        uuid offeringId FK
        string buyerEmail
        enum provider
        enum environment
        string providerSubscriptionId UK
        enum status
        datetime currentPeriodStart
        datetime currentPeriodEnd
        boolean cancelAtCycleEnd
        datetime canceledAt
        string failureReason
        datetime createdAt
        datetime updatedAt
    }

    %% Shared - Webhook Events
    ProviderEvent {
        uuid id PK
        enum provider UK
        string scope UK
        string providerEventId UK
        string eventType
        json headers
        text rawBody
        datetime processedAt
        string note
        string error
        datetime receivedAt
    }

    %% Relationships
    Subscription }o--|| PlatformPlanPrice : "references"
    Payment }o--o| AiCreditPurchase : "references"
    Payment }o--o| Subscription : "references"

    ProjectOrder }o--|| Project : "belongs to"
    ProjectOrder }o--|| PaymentConnection : "uses"
    ProjectOrder }o--|| ProjectOffering : "purchases"

    ProjectSubscription }o--|| Project : "belongs to"
    ProjectSubscription }o--|| PaymentConnection : "uses"
    ProjectSubscription }o--|| ProjectOffering : "subscribes to"

    PaymentConnection }o--|| Project : "belongs to"
    ProjectOffering }o--|| Project : "belongs to"
```

## Notes

- **Platform Flow**: Folio receives payments for AI credits and platform subscriptions
- **Project Flow**: Creators receive payments through their projects (BYOP - Bring Your Own Payment)
- **ProviderProduct**: Maps internal prices/offerings to provider-specific objects (e.g., Razorpay plans)
- **ProviderEvent**: Stores all verified webhook events for audit and replay
- **Payment**: Central revenue record - one row per money movement (supports both platform and project flows)
