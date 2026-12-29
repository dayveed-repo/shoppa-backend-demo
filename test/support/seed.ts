import type { FakePrisma } from './fake-prisma.js';

/** A user in the fake database; returns the id. */
export async function seedUser(
  prisma: FakePrisma,
  phone: string,
  firstName = 'Ada',
  lastName = 'Obi',
): Promise<string> {
  const row = await prisma.user.create({
    data: {
      firstName,
      lastName,
      email: `${phone}@mail.com`,
      phone,
      passwordHash: 'hash',
      avatarUrl: null,
    },
  });
  return row.id;
}

/** A buyer's post, open for offers; returns the id. */
export async function seedPost(
  prisma: FakePrisma,
  buyerId: string,
  paymentType:
    'FULL' | 'TWO_INSTALMENTS' | 'THREE_INSTALMENTS' = 'THREE_INSTALMENTS',
): Promise<string> {
  const post = await prisma.post.create({
    data: {
      buyerId,
      category: 'Grocery (food stuffs)',
      note: 'Pick firm, ripe ones.',
      budgetAmount: 6_000_000,
      paymentType,
      deliveryAddress: 'National Theatre, Iganmu, Lagos',
      items: { create: [{ name: 'Tomatoes', imageUrl: null, position: 0 }] },
      instalments: { create: [] },
    },
  });
  return post.id;
}

/** A shopper's offer on the post with its chat; returns both ids. */
export async function seedOffer(
  prisma: FakePrisma,
  postId: string,
  buyerId: string,
  shopperId: string,
  priceAmount = 5_000_000,
): Promise<{ offerId: string; conversationId: string }> {
  const offer = await prisma.offer.create({
    data: {
      postId,
      shopperId,
      priceAmount,
      conversation: {
        create: {
          postId,
          buyerId,
          shopperId,
          messages: {
            create: { senderId: shopperId, body: 'I can get these.' },
          },
        },
      },
    },
  });
  return { offerId: offer.id, conversationId: offer.conversation.id };
}
