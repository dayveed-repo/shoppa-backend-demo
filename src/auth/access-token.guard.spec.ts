import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AccessTokenGuard } from './access-token.guard.js';
import type { AuthenticatedRequest } from './current-user.decorator.js';
import type { TokenService } from './token.service.js';

const verifyAccess = vi.fn();
const reflector = new Reflector();
const guard = new AccessTokenGuard(reflector, {
  verifyAccess,
} as unknown as TokenService);

function contextWith(authorization?: string, isPublic = false) {
  const request = { headers: { authorization } } as AuthenticatedRequest;
  vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(isPublic);
  const context = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { context, request };
}

describe('AccessTokenGuard', () => {
  beforeEach(() => verifyAccess.mockReset());

  it('lets public routes through without a token', async () => {
    const { context } = contextWith(undefined, true);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(verifyAccess).not.toHaveBeenCalled();
  });

  it('puts the user on the request for a valid bearer token', async () => {
    verifyAccess.mockResolvedValue('user-1');
    const { context, request } = contextWith('Bearer good');
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(verifyAccess).toHaveBeenCalledWith('good');
    expect(request.user).toEqual({ id: 'user-1' });
  });

  it.each([undefined, 'good', 'Basic abc', 'Bearer'])(
    'refuses header %j with 401',
    async (header) => {
      const { context } = contextWith(header);
      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    },
  );

  it('passes on the 401 for a bad token', async () => {
    const rejecting = new AccessTokenGuard(reflector, {
      verifyAccess: () => Promise.reject(new UnauthorizedException()),
    } as unknown as TokenService);
    const { context } = contextWith('Bearer bad');
    const error = await rejecting.canActivate(context).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnauthorizedException);
  });
});
