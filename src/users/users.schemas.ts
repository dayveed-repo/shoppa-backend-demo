import { z } from 'zod';
import {
  emailSchema,
  firstNameSchema,
  lastNameSchema,
} from '../common/fields.js';

/**
 * PATCH /users/me: every field optional, with the sign-up rules (trimmed,
 * email lowercased). The phone can't be changed, so it isn't accepted.
 * Sending nothing at all is caught in the service, where the photo is known.
 */
export const updateProfileSchema = z.object({
  firstName: firstNameSchema.optional(),
  lastName: lastNameSchema.optional(),
  email: emailSchema.optional(),
});
export type UpdateProfileBody = z.infer<typeof updateProfileSchema>;
