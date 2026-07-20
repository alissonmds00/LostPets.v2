import { Role } from "@Lost-Pets-v2/db";
import { z } from "zod";

export { Role };
export const RoleSchema = z.nativeEnum(Role);
