// The floor: with no model and no evidence, never start file work.
export function classify() {
  return { action: 'no_file' };
}
