import { z } from 'zod';

export interface FieldMeta {
  label: string;
  help?: string;
  secret?: boolean;
  placeholder?: string;
}

export interface CredentialField extends FieldMeta {
  key: string;
  secret: boolean;
}

export interface CredentialModule<I extends z.ZodObject = z.ZodObject, R extends z.ZodObject = z.ZodObject> {
  input: I;
  runtime: R;
  fields: Record<string, FieldMeta>;
  generated: string[];                                           // runtime keys − input keys − providerSet (server-created)
  providerSet: string[];                                         // runtime keys the provider sets (e.g. a webhook secret returned by createWebhook) — never generated, never asked from a human
  inputFields: CredentialField[];
  displayHint: (c: z.infer<R>) => string;
}

export function defineCredentials<I extends z.ZodObject, R extends z.ZodObject = I>(module: {
  input: I;
  runtime?: R;
  providerSet?: readonly (keyof z.infer<R> & string)[];
  fields: { [K in keyof z.infer<I>]: FieldMeta };
  displayHint: (c: z.infer<R>) => string;
}): CredentialModule<I, R> {
  const runtime = (module.runtime ?? module.input) as unknown as R;
  const inputKeys = Object.keys(module.input.shape);
  const runtimeKeys = new Set(Object.keys(runtime.shape));
  const providerSet: string[] = [...(module.providerSet ?? [])];

  for (const key of inputKeys) {
    if (!runtimeKeys.has(key)) {
      throw new Error(`credentials: input key "${key}" missing from runtime schema`);
    }
  }
  for (const key of Object.keys(module.fields)) {
    if (!inputKeys.includes(key)) {
      throw new Error(`credentials: field meta for unknown input key "${key}"`);
    }
  }
  for (const key of providerSet) {
    if (!runtimeKeys.has(key) || inputKeys.includes(key)) {
      throw new Error(`credentials: providerSet key "${key}" must be a runtime-only key`);
    }
  }

  const generated = [...runtimeKeys].filter((k) => !inputKeys.includes(k) && !providerSet.includes(k));
  const inputFields: CredentialField[] = inputKeys.map((key) => ({
    key,
    secret: false,
    ...module.fields[key],
  }));

  return {
    input: module.input,
    runtime,
    fields: module.fields as Record<string, FieldMeta>,
    generated,
    providerSet,
    inputFields,
    displayHint: module.displayHint,
  };
}
