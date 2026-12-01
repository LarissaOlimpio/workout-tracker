import axios from 'axios';
import { ConfigService } from '@nestjs/config';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { ContentLanguage } from '../../user/profile/types/user-profile.enums.js';
import { resolveVideoLanguage, YoutubeService } from './youtube.service.js';

describe('YoutubeService language mapping', () => {
  const get = vi.fn();
  const axiosSpy = vi.spyOn(axios, 'create').mockReturnValue({ get } as never);
  const service = new YoutubeService({ get: () => 'test-key' } as unknown as ConfigService);

  afterEach(() => get.mockReset());
  afterAll(() => axiosSpy.mockRestore());

  it('discards declared videos in the wrong language', async () => {
    get.mockResolvedValue({ status: 200, data: { items: [
      { id: 'wrong', snippet: { defaultAudioLanguage: 'en-US', title: 'Treino em casa' } },
    ] } });

    await expect(service.details(['wrong'], ContentLanguage.PT)).resolves.toEqual([]);
  });

  it.each([
    ['pt-BR', ContentLanguage.PT],
    ['en-US', ContentLanguage.EN],
  ] as const)('normalizes %s to %s', (declared, language) => {
    expect(resolveVideoLanguage({ defaultLanguage: declared }, language)).toBe(language);
  });

  it('keeps unknown-language videos only when the requested-language heuristic matches', () => {
    expect(resolveVideoLanguage({ title: 'Treino iniciante em casa' }, ContentLanguage.PT)).toBe(ContentLanguage.PT);
    expect(resolveVideoLanguage({ title: 'Full body home workout' }, ContentLanguage.EN)).toBe(ContentLanguage.EN);
    expect(resolveVideoLanguage({ title: 'Treino para iniciantes' }, ContentLanguage.EN)).toBeNull();
    expect(resolveVideoLanguage({ title: 'Exercise routine' }, ContentLanguage.PT)).toBeNull();
  });
});
