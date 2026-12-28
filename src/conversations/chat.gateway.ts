import { Logger } from '@nestjs/common';
import {
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { TokenService } from '../auth/token.service.js';
import { ChatEventsService } from './chat-events.service.js';

/** The event a socket gets just before it's closed because its token ran out. */
export const SESSION_EXPIRED_EVENT = 'session:expired';
/** The `connect_error` message for a missing, bad or expired token. */
export const UNAUTHORIZED = 'unauthorized';

/** Each person's room: every device they have open joins it. */
export const roomOf = (userId: string) => `user:${userId}`;

interface SocketData {
  userId: string;
  expiresAt: Date;
}

/**
 * Realtime chat (prompts/05-messaging.md). Same host and port as the API, at
 * `/socket.io`. The app connects with `auth: { token: <access token> }` and
 * only listens: sends and reads go through the REST routes, which tell
 * `ChatEventsService`, which this gateway plugs into.
 */
@WebSocketGateway({ path: '/socket.io', serveClient: false })
export class ChatGateway
  implements
    OnGatewayInit<Server>,
    OnGatewayConnection<Socket>,
    OnGatewayDisconnect<Socket>
{
  private readonly logger = new Logger(ChatGateway.name);
  /** Closes each socket when its token runs out. */
  private readonly expiryTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly tokens: TokenService,
    private readonly events: ChatEventsService,
  ) {}

  afterInit(server: Server): void {
    // Checked before the connection is accepted: a bad token never connects.
    server.use((socket, next) => {
      const token: unknown = socket.handshake.auth?.token;
      if (typeof token !== 'string' || !token) {
        next(new Error(UNAUTHORIZED));
        return;
      }
      this.tokens.readAccess(token).then(
        ({ userId, expiresAt }) => {
          const data: SocketData = { userId, expiresAt };
          socket.data = data;
          next();
        },
        () => next(new Error(UNAUTHORIZED)),
      );
    });
    this.events.attach((userId, event, payload) => {
      server.to(roomOf(userId)).emit(event, payload);
    });
  }

  async handleConnection(socket: Socket): Promise<void> {
    const { userId, expiresAt } = socket.data as SocketData;
    await socket.join(roomOf(userId));
    const timer = setTimeout(
      () => {
        socket.emit(SESSION_EXPIRED_EVENT);
        socket.disconnect(true);
      },
      Math.max(0, expiresAt.getTime() - Date.now()),
    );
    this.expiryTimers.set(socket.id, timer);
    this.logger.debug(`Socket connected for user ${userId}`);
  }

  handleDisconnect(socket: Socket): void {
    clearTimeout(this.expiryTimers.get(socket.id));
    this.expiryTimers.delete(socket.id);
  }
}
