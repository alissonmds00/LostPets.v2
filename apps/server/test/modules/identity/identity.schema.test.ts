import { describe, expect, it } from "vitest";

import { completeOnboardingBodySchema, identityResponseSchema } from "../../../src/modules/identity/identity.schema";

describe("completeOnboardingBodySchema", () => {
  it("accepts a valid payload and normalizes the CPF", () => {
    const result = completeOnboardingBodySchema.parse({
      email: "ana@example.com",
      username: "ana",
      cpf: "111.444.777-35",
      name: "Ana",
    });

    expect(result.cpf).toBe("11144477735");
  });

  it("rejects an invalid CPF", () => {
    expect(() =>
      completeOnboardingBodySchema.parse({
        email: "ana@example.com",
        username: "ana",
        cpf: "123.456.789-00",
        name: "Ana",
      }),
    ).toThrow();
  });
});

describe("identityResponseSchema", () => {
  it("strips fields not declared in the schema, like cpfHash", () => {
    const parsed = identityResponseSchema.parse({
      id: "identity_1",
      email: "ana@example.com",
      username: "ana",
      name: "Ana",
      role: "USER",
      status: "ACTIVE",
      createdAt: new Date(),
      cpfHash: "should-not-survive",
      externalAuthId: "should-not-survive",
    });

    expect(parsed).not.toHaveProperty("cpfHash");
    expect(parsed).not.toHaveProperty("externalAuthId");
  });
});
