export function normalizeCpf(raw: string): string {
  return raw.replace(/\D/g, "");
}

export function isValidCpf(raw: string): boolean {
  const cpf = normalizeCpf(raw);
  if (!/^\d{11}$/.test(cpf)) return false;
  if (/^(\d)\1{10}$/.test(cpf)) return false;

  const digits = cpf.split("").map(Number);

  // Módulo 11 conforme o algoritmo de cálculo dos dígitos verificadores publicado pela Receita
  // Federal: resto = (soma * 10) % 11; dígito = resto === 10 ? 0 : resto.
  const checkDigit = (base: number[]) => {
    const sum = base.reduce((acc, digit, index) => acc + digit * (base.length + 1 - index), 0);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };

  const firstCheck = checkDigit(digits.slice(0, 9));
  if (firstCheck !== digits[9]) return false;

  const secondCheck = checkDigit(digits.slice(0, 10));
  return secondCheck === digits[10];
}
