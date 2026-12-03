import type { Request } from 'express';

export interface AuthenticatedUser {
  id: string;
  name: string;
  nickname?: string | null;
  email: string;
  avatarUrl: string | null;
  coupleId: string | null;
  createdAt: Date;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}
