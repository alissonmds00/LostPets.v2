import { describe, expect, it } from "vitest";

import { hashCpf } from "../../../src/infra/crypto/hash-cpf";

describe("hashCpf", () => {
  it("produces the same hash for the same input and secret", () => {
    expect(hashCpf("11144477735", "secret-a")).toBe(hashCpf("11144477735", "secret-a"));
  });

  it("produces different hashes for different input", () => {
    expect(hashCpf("11144477735", "secret-a")).not.toBe(hashCpf("52998224725", "secret-a"));
  });

  it("produces different hashes for different secrets", () => {
    expect(hashCpf("11144477735", "secret-a")).not.toBe(hashCpf("11144477735", "secret-b"));
  });

  it("produces a 64-character hex string", () => {
    expect(hashCpf("11144477735", "secret-a")).toMatch(/^[0-9a-f]{64}$/);
  });
});
