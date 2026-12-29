import { Injectable } from '@nestjs/common';
import type { OrderResponse } from '../orders/order.response.js';
import { toMessageResponse, type MessageRow } from './message.response.js';

/** The two people in a chat. */
export interface ChatPeople {
  buyerId: string;
  shopperId: string;
}

/**
 * Sends an event to one person, on every device they have open. The realtime
 * gateway plugs this in when it starts; until then events go nowhere.
 */
export type ChatEventSink = (
  userId: string,
  event: string,
  payload: unknown,
) => void;

/**
 * What the chat tells both people as it happens (prompts/05-messaging.md):
 * `message:new` after a send, `messages:read` after a chat is read, and
 * `order:updated` after its offer is paid for (prompts/06-wallet-payments.md).
 * Nothing here knows about sockets, so the message routes work and test the
 * same with or without the gateway.
 */
@Injectable()
export class ChatEventsService {
  private sink: ChatEventSink = () => undefined;

  attach(sink: ChatEventSink): void {
    this.sink = sink;
  }

  /** Each person gets the message with `mine` set for them. */
  messageSent(conversationId: string, people: ChatPeople, row: MessageRow) {
    for (const userId of [people.buyerId, people.shopperId]) {
      this.sink(userId, 'message:new', {
        conversationId,
        message: toMessageResponse(row, userId),
      });
    }
  }

  /** Both people get the same order: there's nothing per person in it. */
  orderUpdated(
    conversationId: string,
    people: ChatPeople,
    order: OrderResponse,
  ) {
    for (const userId of [people.buyerId, people.shopperId]) {
      this.sink(userId, 'order:updated', { conversationId, order });
    }
  }

  messagesRead(
    conversationId: string,
    people: ChatPeople,
    readerId: string,
    readAt: Date,
  ) {
    const payload = {
      conversationId,
      readerId,
      readAt: readAt.toISOString(),
    };
    for (const userId of [people.buyerId, people.shopperId]) {
      this.sink(userId, 'messages:read', payload);
    }
  }
}
