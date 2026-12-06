export type ReleaseTrack = {
  id: string;
  position: string;
  title: string;
  duration: string;
  vocalsBy: string;
  remixBy: string;
  version: number;
};
export type Release = {
  id: string;
  handle: string;
  title: string;
  image: string | null;
};

export type AudioJobStatus =
  | "uploading"
  | "processing"
  | "ready"
  | "failed"
  | "cancelled";

export type AudioTrack = {
  id: string;
  productId: string;
  publishedJobId: string | null;
  pendingJobId: string | null;
  deleting: boolean;
};

export type AudioJob = {
  id: string;
  trackId: string;
  trackKey: string;
  productId: string;
  size: number;
  filename: string;
  status: AudioJobStatus;
  createdAt: string;
  error?: string;
  waveform?: number[];
  previousJobId?: string | null;
  leaseUntil?: number | null;
};
