import type { integrations, posts } from '@penglaris/db';
import type { ResolvedChannelCredentials } from './channel-credentials-service';

type IntegrationRow = typeof integrations.$inferSelect;
type PostRow = typeof posts.$inferSelect;

export interface PublishResult {
  releaseURL?: string;
  externalId?: string;
}

/**
 * Kontrak publisher eksternal. Satu-satunya implementasi produksi saat ini
 * adalah `UnconfiguredPostPublisher` yang GAGAL JAJUH — belum ada adapter
 * provider/OAuth per channel di fase ini.
 */
export interface PostPublisher {
  publish(
    post: PostRow,
    integration: IntegrationRow,
    credentials: ResolvedChannelCredentials | null,
  ): Promise<PublishResult>;
}

export class PublisherUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PublisherUnavailableError';
  }
}

export class UnconfiguredPostPublisher implements PostPublisher {
  async publish(
    _post: PostRow,
    _integration: IntegrationRow,
    _credentials: ResolvedChannelCredentials | null,
  ): Promise<PublishResult> {
    throw new PublisherUnavailableError(
      'Klien provider channel belum tersedia pada runtime ini; publikasi eksternal tidak dijalankan.',
    );
  }
}
