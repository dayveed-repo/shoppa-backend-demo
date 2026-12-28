import { createPostSchema, ITEM_IMAGE_URL } from './posts.schemas.js';

const IMAGE =
  'https://res.cloudinary.com/demo-cloud/image/upload/v1/shoppa/items/abc.jpg';

const valid = {
  category: '  Grocery (food stuffs) ',
  note: ' Help me blend the pepper all together ',
  budget: 50_000,
  paymentType: 'TWO_INSTALMENTS',
  deliveryAddress: ' Ikeja City Mall, Alausa, Ikeja, Lagos ',
  items: [{ name: ' Tomatoes ', imageUrl: IMAGE }, { name: 'Prawns' }],
};

const messages = (body: unknown) => {
  const result = createPostSchema.safeParse(body);
  return result.success ? [] : result.error.issues.map((i) => i.message);
};

describe('createPostSchema', () => {
  it('accepts a full post and trims the text', () => {
    expect(createPostSchema.parse(valid)).toEqual({
      category: 'Grocery (food stuffs)',
      note: 'Help me blend the pepper all together',
      budget: 50_000,
      paymentType: 'TWO_INSTALMENTS',
      deliveryAddress: 'Ikeja City Mall, Alausa, Ikeja, Lagos',
      items: [{ name: 'Tomatoes', imageUrl: IMAGE }, { name: 'Prawns' }],
    });
  });

  it.each([
    ['empty category', { category: '  ' }, 'Choose a category.'],
    [
      'long category',
      { category: 'x'.repeat(61) },
      'The category can be at most 60 characters.',
    ],
    ['empty note', { note: '' }, 'Add a note.'],
    [
      'note over 250',
      { note: 'x'.repeat(251) },
      'Keep the note to 250 characters.',
    ],
    ['zero budget', { budget: 0 }, 'Enter a budget of at least ₦1.'],
    [
      'fractional budget',
      { budget: 10.5 },
      'Enter your budget in whole naira.',
    ],
    [
      'budget too high',
      { budget: 10_000_001 },
      'Your budget can be at most ₦10,000,000.',
    ],
    ['budget as text', { budget: '50000' }, 'Enter your budget.'],
    [
      'unknown payment type',
      { paymentType: 'FOUR_INSTALMENTS' },
      'Choose how you want to pay.',
    ],
    ['empty address', { deliveryAddress: ' ' }, 'Choose a delivery address.'],
    ['no items', { items: [] }, 'Add at least one item.'],
    [
      '51 items',
      { items: Array.from({ length: 51 }, () => ({ name: 'Rice' })) },
      'A list can have at most 50 items.',
    ],
    ['empty item name', { items: [{ name: ' ' }] }, 'Enter the item name.'],
    [
      'long item name',
      { items: [{ name: 'x'.repeat(81) }] },
      'Item names can be at most 80 characters.',
    ],
    [
      'photo from elsewhere',
      { items: [{ name: 'Rice', imageUrl: 'https://example.com/a.jpg' }] },
      'Add the photo again.',
    ],
  ])('refuses %s', (_case, change, message) => {
    expect(messages({ ...valid, ...change })).toContain(message);
  });

  it('accepts the limits exactly', () => {
    expect(
      messages({
        ...valid,
        note: 'x'.repeat(250),
        budget: 1,
        items: Array.from({ length: 50 }, () => ({ name: 'x'.repeat(80) })),
      }),
    ).toEqual([]);
    expect(messages({ ...valid, budget: 10_000_000 })).toEqual([]);
  });
});

describe('ITEM_IMAGE_URL', () => {
  it.each([
    IMAGE,
    'https://res.cloudinary.com/demo-cloud/image/upload/shoppa/items/abc.png',
    'https://res.cloudinary.com/demo-cloud/image/upload/c_fill,w_512/v17/shoppa/items/a1b2',
  ])('accepts %s', (url) => expect(ITEM_IMAGE_URL.test(url)).toBe(true));

  it.each([
    'http://res.cloudinary.com/demo-cloud/image/upload/shoppa/items/a.jpg',
    'https://res.cloudinary.com/demo-cloud/image/upload/shoppa/avatars/a.jpg',
    'https://res.cloudinary.com.evil.com/x/image/upload/shoppa/items/a.jpg',
    'https://evil.com/res.cloudinary.com/x/image/upload/shoppa/items/a.jpg',
    'https://res.cloudinary.com/demo-cloud/image/upload/shoppa/items/a.jpg?x=1',
  ])('refuses %s', (url) => expect(ITEM_IMAGE_URL.test(url)).toBe(false));
});
