import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Counts signed-in requests per user and everything else per IP address, so
 * "10 posts a minute" means per buyer, while log-in and code limits stay per
 * IP. Runs after `AccessTokenGuard`, which puts the user on the request.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(req: Record<string, any>): Promise<string> {
    const userId = (req.user as { id?: string } | undefined)?.id;
    return Promise.resolve(userId ? `user:${userId}` : `ip:${req.ip}`);
  }
}
