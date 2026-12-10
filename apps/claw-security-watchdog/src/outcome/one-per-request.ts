const EVIDENCE = '$rawEvidence.evidence';

/**
 * What one request is: nginx's request id when the log carries it, else the address, method, path
 * without its query, answer and second. An event that is not a web request is its own.
 */
const REQUEST_KEY = {
  $ifNull: [
    `${EVIDENCE}.requestId`,
    {
      $cond: [
        { $eq: [{ $type: `${EVIDENCE}.method` }, 'string'] },
        {
          source: '$source',
          method: `${EVIDENCE}.method`,
          path: {
            $arrayElemAt: [{ $split: [{ $ifNull: [`${EVIDENCE}.path`, ''] }, '?'] }, 0],
          },
          status: `${EVIDENCE}.status`,
          bytes: `${EVIDENCE}.bytesSent`,
          second: { $substrBytes: ['$detectedAt', 0, 19] },
        },
        '$_id',
      ],
    },
  ],
};

/**
 * One request can raise several detectors, each with its own event. Everything that counts attack
 * requests (messages and dashboard) puts this stage after its `$match`, so they agree.
 */
export const ONE_PER_REQUEST_STAGE = {
  $group: {
    _id: REQUEST_KEY,
    outcome: { $first: '$rawEvidence.outcome' },
    source: { $first: '$source' },
    summary: { $first: '$summary' },
    detectedAt: { $first: '$detectedAt' },
    kind: { $first: '$rawEvidence.kind' },
    family: { $max: `${EVIDENCE}.probeFamily.name` },
    categories: { $max: `${EVIDENCE}.categories` },
  },
};
