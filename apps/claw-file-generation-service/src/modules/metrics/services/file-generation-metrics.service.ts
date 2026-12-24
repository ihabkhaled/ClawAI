import { Injectable, Logger } from '@nestjs/common';

/** The one metrics page of this service: each module registers the section it renders. */
@Injectable()
export class FileGenerationMetricsService {
  private readonly logger = new Logger(FileGenerationMetricsService.name);
  private readonly sections: Array<() => string> = [];

  registerSection(render: () => string): void {
    this.sections.push(render);
  }

  /** A section that fails is left out; it never takes the others down. */
  render(): string {
    return this.sections
      .map((render) => {
        try {
          return render();
        } catch (error: unknown) {
          this.logger.warn(`render: a section is unavailable - ${String(error)}`);
          return '';
        }
      })
      .join('');
  }
}
