/** What one turn asks for. create = a model writes new content; convert = same content, other format, no
 * model writes it; edit = changes content or pixels; fetch = link bytes unchanged. The library actions
 * make no file: search_files lists the user's files; delete_files and send_file need a confirmation. */
export enum FileAction {
  ANSWER_ONLY = 'answer_only',
  CREATE = 'create',
  CONVERT = 'convert',
  EDIT = 'edit',
  FETCH = 'fetch',
  ARCHIVE = 'archive',
  SEARCH_FILES = 'search_files',
  DELETE_FILES = 'delete_files',
  SEND_FILE = 'send_file',
  ASK = 'ask',
  REFUSE = 'refuse',
}
