import { Controller, Get } from '@nestjs/common';

export interface HealthResponse {
  status: 'ok';
}

/**
 * Liveness probe. Lets the mobile app and deploy checks confirm the API is up.
 * Swap for @nestjs/terminus once there is a database to check.
 */
@Controller('health')
export class HealthController {
  @Get()
  check(): HealthResponse {
    return { status: 'ok' };
  }
}
