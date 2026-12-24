/**
 * A read-only run asked for a tool that is not a read. It travels the ordinary repair path: the model is told once
 * and asked again, exactly as for a tool outside the catalog, and only a second refusal ends the run.
 */
export class RuntimeV2ReadOnlyRefusal extends Error {
  constructor(toolName: string, riskClasses: readonly string[]) {
    super(
      `This run is read-only and "${toolName}" is not a read tool (risk classes: ${
        riskClasses.length === 0 ? 'unknown' : riskClasses.join(', ')
      }). It was not run.`,
    );
    this.name = 'RuntimeV2ReadOnlyRefusal';
  }
}
