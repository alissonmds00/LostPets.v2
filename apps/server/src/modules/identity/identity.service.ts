import { hashCpf } from "../../infra/crypto/hash-cpf";
import type { CompleteOnboardingDto, IdentityDto } from "./identity.dto";
import type { IdentityRepository } from "./identity.repository";

export class IdentityService {
  constructor(
    private readonly repository: IdentityRepository,
    private readonly cpfHashSecret: string,
  ) {}

  async completeOnboarding(
    input: CompleteOnboardingDto & { externalAuthId: string; email: string },
  ): Promise<IdentityDto> {
    const cpfHash = hashCpf(input.cpf, this.cpfHashSecret);
    return this.repository.create({
      externalAuthId: input.externalAuthId,
      email: input.email,
      username: input.username,
      name: input.name,
      cpfHash,
    });
  }

  async getByExternalAuthId(externalAuthId: string): Promise<IdentityDto | null> {
    return this.repository.findByExternalAuthId(externalAuthId);
  }
}
