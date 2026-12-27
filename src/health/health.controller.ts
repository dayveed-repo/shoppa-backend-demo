import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';

export interface HealthResponse {
  status: 'ok';
}

/**
 * Liveness probe. Lets the mobile app and deploy checks confirm the API is up.
 * Swap for @nestjs/terminus once there is a database to check.
 * Not rate limited, so deploy checks never get a 429.
 */
@SkipThrottle()
@Controller('health')
export class HealthController {
  @Get()
  check(): HealthResponse {
    return { status: 'ok' };
  }
}
