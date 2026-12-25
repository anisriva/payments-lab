export class PaymentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PaymentValidationError';
  }
}

export class ProviderNotImplementedError extends Error {
  constructor(provider: string) {
    super(`Unknown payment provider: ${provider}`);
    this.name = 'ProviderNotImplementedError';
  }
}

export class InvalidPaymentSignatureError extends Error {
  constructor(public readonly provider: string) {
    super(`Payment signature could not be verified`);
    this.name = 'InvalidPaymentSignatureError';
  }
}

/** The provider answered with a 4xx. Its message is safe to show; status and code let callers branch. */
export class PaymentRequestRejectedError extends Error {
  constructor(
    public readonly provider: string,
    message: string,
    public readonly statusCode: number,
    public readonly providerCode?: string,
  ) {
    super(`${provider} rejected the request: ${message}`);
    this.name = 'PaymentRequestRejectedError';
  }
}

export class PaymentProviderError extends Error {
  public readonly provider: string;
  public readonly cause?: unknown;

  constructor(provider: string, message: string, cause?: unknown) {
    super(`${provider} request failed: ${message}`);
    this.name = 'PaymentProviderError';
    this.provider = provider;
    this.cause = cause;
  }
}

export class PaymentCapabilityNotSupportedError extends Error {
  constructor(provider: string, capability: string) {
    super(`${provider} does not support ${capability}`);
    this.name = 'PaymentCapabilityNotSupportedError';
  }
}

export class PlatformCredentialsMissingError extends Error {
  constructor(provider: string, envVars: string[]) {
    super(`Platform credentials for ${provider} are missing — set: ${envVars.join(', ')}`);
    this.name = 'PlatformCredentialsMissingError';
  }
}
