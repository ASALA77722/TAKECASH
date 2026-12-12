export type VideoAvailability = 'unknown' | 'unavailable' | 'available';
export type VideoWatchState = 'idle' | 'starting' | 'playing' | 'completed' | 'cancelled' | 'failed';
export type ServerValidationState = 'not-requested' | 'pending' | 'validated' | 'rejected' | 'unavailable';

export type ProviderVideo = { id: string; durationSeconds: number | null };
export type ProviderPlaybackReceipt = { providerEventId: string; receivedAt: string };
export type ServerVideoConfirmation = {
  attemptId: string;
  state: 'validated' | 'rejected';
  confirmedAt: string;
  countedAt: string | null;
};

/**
 * Integration boundaries only. The public preview registers no implementation.
 * The provider may report a receipt, but only the server can validate or count it.
 */
export interface VideoProviderPort {
  listCatalog(): Promise<ProviderVideo[]>;
  start(videoId: string): Promise<ProviderPlaybackReceipt>;
}

/** Server-side boundary; there is deliberately no browser implementation. */
export interface VideoServerValidationPort {
  confirm(providerReceipt: ProviderPlaybackReceipt): Promise<ServerVideoConfirmation>;
}

export type VideoExperienceSnapshot = {
  availability: VideoAvailability;
  watchState: VideoWatchState;
  validationState: ServerValidationState;
};
