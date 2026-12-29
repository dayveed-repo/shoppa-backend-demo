import { ChatEventsService } from './chat-events.service.js';

const people = { buyerId: 'buyer-1', shopperId: 'shopper-1' };
const row = {
  id: 'message-1',
  clientId: null,
  senderId: 'buyer-1',
  body: 'Hi',
  createdAt: new Date('2026-12-28T10:00:00Z'),
  readAt: null,
  images: [],
};

describe('ChatEventsService', () => {
  it('sends both people the same order after a payment', () => {
    const events = new ChatEventsService();
    const sink = vi.fn();
    events.attach(sink);
    const order = { id: 'order-1' } as never;

    events.orderUpdated('chat-1', people, order);

    expect(sink.mock.calls).toEqual([
      ['buyer-1', 'order:updated', { conversationId: 'chat-1', order }],
      ['shopper-1', 'order:updated', { conversationId: 'chat-1', order }],
    ]);
  });

  it('goes nowhere until the realtime gateway plugs in', () => {
    const events = new ChatEventsService();
    expect(() => events.messageSent('chat-1', people, row)).not.toThrow();
  });

  it('sends each person the message with mine set for them', () => {
    const events = new ChatEventsService();
    const sink = vi.fn();
    events.attach(sink);

    events.messageSent('chat-1', people, row);

    expect(sink.mock.calls).toEqual([
      [
        'buyer-1',
        'message:new',
        {
          conversationId: 'chat-1',
          message: expect.objectContaining({ id: 'message-1', mine: true }),
        },
      ],
      [
        'shopper-1',
        'message:new',
        {
          conversationId: 'chat-1',
          message: expect.objectContaining({ id: 'message-1', mine: false }),
        },
      ],
    ]);
  });

  it('tells both people who read the chat and when', () => {
    const events = new ChatEventsService();
    const sink = vi.fn();
    events.attach(sink);
    const readAt = new Date('2026-12-28T10:05:00Z');

    events.messagesRead('chat-1', people, 'shopper-1', readAt);

    const payload = {
      conversationId: 'chat-1',
      readerId: 'shopper-1',
      readAt: '2026-12-28T10:05:00.000Z',
    };
    expect(sink.mock.calls).toEqual([
      ['buyer-1', 'messages:read', payload],
      ['shopper-1', 'messages:read', payload],
    ]);
  });
});
