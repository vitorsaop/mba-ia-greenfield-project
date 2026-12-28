import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import type { JwtPayload } from '../../src/auth/auth.types';
import type { Channel } from '../../src/channels/entities/channel.entity';
import { createChannel } from '../../src/test/videos';
import type { TestApp } from './test-app';

export interface AuthenticatedUser {
  channel: Channel;
  /** Valor do cabeçalho `Authorization`. */
  authorization: string;
}

export async function createAuthenticatedUser(
  app: TestApp,
): Promise<AuthenticatedUser> {
  const channel = await createChannel(app.get(DataSource));
  const payload: JwtPayload = {
    sub: channel.user_id,
    email: `${channel.nickname}@example.com`,
  };
  const token = await app.get(JwtService).signAsync(payload);
  return { channel, authorization: `Bearer ${token}` };
}
