export type OpenrouterVideoStartResponse = {
  id?: string;
  polling_url?: string;
  status?: string;
};

export type OpenrouterVideoPollResponse = {
  id?: string;
  status?: string;
  unsigned_urls?: string[];
  error?: string | { message?: string };
  usage?: { cost?: number; is_byok?: boolean };
};

export type OpenrouterVideoLimits = {
  startTimeoutMs: number;
  pollTimeoutMs: number;
  downloadTimeoutMs: number;
  maxBytes: number;
};

export type OpenrouterVideoStartBody = {
  model: string;
  prompt: string;
  duration: number;
  aspect_ratio: string;
  resolution: string;
  generate_audio?: boolean;
  frame_images?: Array<{
    type: 'image_url';
    image_url: { url: string };
    frame_type: 'first_frame';
  }>;
};
