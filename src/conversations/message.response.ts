import type { PageInfo } from '../common/paging.js';

/** One chat message, as the list, a send and the socket give it. */
export interface MessageResponse {
  id: string;
  /** The app's id for the send, so it can match its faded bubble. */
  clientId: string | null;
  senderId: string;
  /** True when the caller sent it. */
  mine: boolean;
  body: string | null;
  images: { url: string; width: number; height: number }[];
  createdAt: string;
  /** When the other person read it; null while unread. */
  readAt: string | null;
}

export interface MessagePage extends PageInfo {
  messages: MessageResponse[];
}

export interface MessageRow {
  id: string;
  clientId: string | null;
  senderId: string;
  body: string | null;
  createdAt: Date;
  readAt: Date | null;
  images: { url: string; width: number; height: number }[];
}

/** What every message query selects, photos in order. */
export const MESSAGE_SELECT = {
  id: true,
  clientId: true,
  senderId: true,
  body: true,
  createdAt: true,
  readAt: true,
  images: {
    orderBy: { position: 'asc' },
    select: { url: true, width: true, height: true },
  },
} as const;

export function toMessageResponse(
  row: MessageRow,
  viewerId: string,
): MessageResponse {
  return {
    id: row.id,
    clientId: row.clientId,
    senderId: row.senderId,
    mine: row.senderId === viewerId,
    body: row.body,
    images: row.images.map(({ url, width, height }) => ({
      url,
      width,
      height,
    })),
    createdAt: row.createdAt.toISOString(),
    readAt: row.readAt?.toISOString() ?? null,
  };
}
