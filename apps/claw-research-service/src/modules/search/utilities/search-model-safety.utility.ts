import { filterPromptInjection } from '../../../common/utilities/content-safety.utility';
import type { SearchExecutionResult } from '../types/search-execution-result.types';

const instructs = (text: string): boolean => filterPromptInjection(text).detected.length > 0;

/** A result that instructs a model keeps its link and loses its text; its title too when the title does it. */
export function forModelReader(answer: SearchExecutionResult): SearchExecutionResult {
  return {
    ...answer,
    results: answer.results.map((result) => {
      const titleInstructs = instructs(result.title ?? '');
      if (!titleInstructs && !instructs(`${result.snippet ?? ''}\n${result.pageText ?? ''}`)) {
        return result;
      }
      const { pageText: _withheld, ...rest } = result;
      return { ...rest, title: titleInstructs ? '' : result.title, snippet: null };
    }),
  };
}
