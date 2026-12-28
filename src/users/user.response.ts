import type { User } from '../generated/prisma/client.js';

/** What the API returns for a user. Never the password hash. */
export interface UserResponse {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  avatarUrl: string | null;
  goal: User['goal'];
  createdAt: string;
}

export function toUserResponse(user: User): UserResponse {
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,
    avatarUrl: user.avatarUrl,
    goal: user.goal,
    createdAt: user.createdAt.toISOString(),
  };
}
