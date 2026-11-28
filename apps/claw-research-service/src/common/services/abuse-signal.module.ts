import { Global, Module } from '@nestjs/common';

import { AbuseSignalReporter } from './abuse-signal-reporter.service';

@Global()
@Module({
  providers: [AbuseSignalReporter],
  exports: [AbuseSignalReporter],
})
export class AbuseSignalModule {}
