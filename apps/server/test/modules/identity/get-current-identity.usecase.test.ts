import { describe, expect, it } from "vitest";

import { getCurrentIdentityUsecase } from "../../../src/modules/identity/get-current-identity.usecase";
import type { IdentityDto } from "../../../src/modules/identity/identity.dto";

describe("getCurrentIdentityUsecase", () => {
  it("returns the identity already resolved by the auth guard", () => {
    const identity: IdentityDto = {
      id: "identity_1",
      email: "ana@example.com",
      username: "ana",
      name: "Ana",
      role: "USER",
      status: "ACTIVE",
      createdAt: new Date(),
    } as never;

    expect(getCurrentIdentityUsecase(identity)).toBe(identity);
  });
});
