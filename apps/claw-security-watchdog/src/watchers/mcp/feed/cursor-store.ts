import { getDatabase } from '../../../shared/mongo-client.js';

export interface McpFeedCursors {
  invocations: string | null;
  servers: string | null;
}

/** Where the feed position survives a restart. A port so tests need no Mongo. */
export interface McpCursorStore {
  load(): Promise<McpFeedCursors | null>;
  save(cursors: McpFeedCursors): Promise<void>;
}

const COLLECTION = 'watchdog_mcp_feed_cursor';
const DOCUMENT_ID = 'plugin-service-activity-feed';

interface CursorDocument {
  _id: string;
  invocations: string | null;
  servers: string | null;
  savedAt: Date;
}

/** One document in the watchdog's own database. */
export class MongoMcpCursorStore implements McpCursorStore {
  async load(): Promise<McpFeedCursors | null> {
    const database = await getDatabase();
    const document = await database
      .collection<CursorDocument>(COLLECTION)
      .findOne({ _id: DOCUMENT_ID });
    return document === null
      ? null
      : { invocations: document.invocations, servers: document.servers };
  }

  async save(cursors: McpFeedCursors): Promise<void> {
    const database = await getDatabase();
    await database
      .collection<CursorDocument>(COLLECTION)
      .replaceOne({ _id: DOCUMENT_ID }, { ...cursors, savedAt: new Date() }, { upsert: true });
  }
}
