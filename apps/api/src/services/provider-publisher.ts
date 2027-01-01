import { PublisherUnavailableError, type PostPublisher } from './post-publisher';

/** Dispatcher publisher produksi berdasarkan `integration.providerIdentifier`. */
export class ProviderPublisher implements PostPublisher {
  constructor(private readonly publishers: Readonly<Record<string, PostPublisher>>) {}

  publish(...args: Parameters<PostPublisher['publish']>) {
    const publisher = this.publishers[args[1].providerIdentifier];
    if (!publisher) throw new PublisherUnavailableError('Channel tidak tersedia untuk publikasi ini.');
    return publisher.publish(...args);
  }
}
