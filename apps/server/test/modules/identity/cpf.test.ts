import { describe, expect, it } from "vitest";

import { isValidCpf, normalizeCpf } from "../../../src/modules/identity/cpf";

describe("normalizeCpf", () => {
  it("strips punctuation", () => {
    expect(normalizeCpf("111.444.777-35")).toBe("11144477735");
  });
});

describe("isValidCpf", () => {
  it("accepts a valid CPF with punctuation", () => {
    expect(isValidCpf("111.444.777-35")).toBe(true);
  });

  it("accepts a second valid CPF", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
  });

  it("rejects a CPF with a wrong check digit", () => {
    expect(isValidCpf("123.456.789-00")).toBe(false);
  });

  it("rejects a CPF with all repeated digits", () => {
    expect(isValidCpf("000.000.000-00")).toBe(false);
  });

  it("rejects a CPF with the wrong length", () => {
    expect(isValidCpf("123456789")).toBe(false);
  });
});
