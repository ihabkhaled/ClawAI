/** What one word of a short answer says. A word with none of these makes the message a request. */
export enum AnswerWord {
  YES = 'YES',
  NO = 'NO',
  /** "but", "if", "only": the answer depends on something. */
  CONDITION = 'CONDITION',
  /** "mine", "I have permission". */
  OWN = 'OWN',
  DELETE = 'DELETE',
  /** Says nothing by itself: "please", "it is", "the video". */
  FILLER = 'FILLER',
}
