/** Why a generation failed, as stored and shown. The interface translates each code. */
export const GENERATION_FAILURES = {
  STORAGE_TIMEOUT: {
    code: 'STORAGE_TIMEOUT',
    message: 'The file was made but saving it took too long. No file was kept. Please try again.',
  },
  STORAGE_FAILED: {
    code: 'STORAGE_FAILED',
    message: 'The file was made but could not be saved. No file was kept. Please try again.',
  },
  CONVERSION_FAILURE: {
    code: 'CONVERSION_FAILURE',
    message: 'The content could not be turned into this file format. Please try again.',
  },
} as const;
