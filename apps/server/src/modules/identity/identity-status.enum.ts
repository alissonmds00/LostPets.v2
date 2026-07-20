import { IdentityStatus } from "@Lost-Pets-v2/db";
import { z } from "zod";

export { IdentityStatus };
export const IdentityStatusSchema = z.nativeEnum(IdentityStatus);
