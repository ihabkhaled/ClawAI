/**
 * Most items one `POST /context-packs/import` may carry. Every item is a database row,
 * a RabbitMQ event and an embedding call, so the count bounds the work as much as the
 * 4 MiB body does. A pack is read into one chat prompt through a budget; 200 items is
 * far past a hand-made pack. A request over it is refused whole with 400 (no pack made).
 */
export const CONTEXT_PACK_IMPORT_MAX_ITEMS = 200;

/** `errors[]` text for an item that could not be added (never the underlying message). */
export const CONTEXT_PACK_IMPORT_ITEM_FAILED = 'create_failed';
