export type ModelRetirement = {
  model: string;
  successor: string;
  retiresAtMs: number;
};

export type ThreadModelChoices = {
  preferredProvider: string | null;
  preferredModel: string | null;
  judgeModel: string | null;
  criticModel: string | null;
};
