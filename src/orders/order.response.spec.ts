import {
  paymentTitle,
  toOrderResponse,
  type OrderRow,
} from './order.response.js';

describe('paymentTitle', () => {
  it('names the payment and how many there are', () => {
    expect(paymentTitle('Grocery', 1, 3)).toBe('Grocery · 1st of 3');
    expect(paymentTitle('Grocery', 2, 2)).toBe('Grocery · 2nd of 2');
    expect(paymentTitle('Grocery', 3, 3)).toBe('Grocery · 3rd of 3');
  });

  it('is just the category for a full payment', () => {
    expect(paymentTitle('Grocery', 1, 1)).toBe('Grocery');
  });
});

describe('toOrderResponse', () => {
  const row: OrderRow = {
    id: 'o1',
    postId: 'p1',
    offerId: 'f1',
    buyerId: 'b1',
    shopperId: 's1',
    status: 'ACTIVE',
    priceAmount: 5_000_000,
    currency: 'NGN',
    paymentType: 'THREE_INSTALMENTS',
    heldAmount: 1_666_666,
    completedAt: null,
    createdAt: new Date('2026-12-29T10:00:00Z'),
    payments: [
      {
        id: 'x3',
        position: 3,
        amount: 1_666_668,
        dueOn: new Date('2027-01-12T00:00:00Z'),
        paidAt: null,
      },
      {
        id: 'x1',
        position: 1,
        amount: 1_666_666,
        dueOn: new Date('2026-12-29T00:00:00Z'),
        paidAt: new Date('2026-12-29T10:00:00Z'),
      },
      {
        id: 'x2',
        position: 2,
        amount: 1_666_666,
        dueOn: new Date('2027-01-05T00:00:00Z'),
        paidAt: null,
      },
    ],
    offer: { conversation: { id: 'c1' } },
  };

  it('works out paid and left, with payments in order and dates as days', () => {
    expect(toOrderResponse(row)).toEqual({
      id: 'o1',
      postId: 'p1',
      offerId: 'f1',
      conversationId: 'c1',
      status: 'ACTIVE',
      priceAmount: 5_000_000,
      currency: 'NGN',
      paymentType: 'THREE_INSTALMENTS',
      heldAmount: 1_666_666,
      paidAmount: 1_666_666,
      leftAmount: 3_333_334,
      payments: [
        {
          position: 1,
          amount: 1_666_666,
          dueOn: '2026-12-29',
          paidAt: '2026-12-29T10:00:00.000Z',
        },
        { position: 2, amount: 1_666_666, dueOn: '2027-01-05', paidAt: null },
        { position: 3, amount: 1_666_668, dueOn: '2027-01-12', paidAt: null },
      ],
      completedAt: null,
      createdAt: '2026-12-29T10:00:00.000Z',
    });
  });
});
