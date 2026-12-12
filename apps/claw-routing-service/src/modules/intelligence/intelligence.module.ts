// SCAFFOLD: stream R.8 (09-r8-advanced-intelligence)
// Umbrella module for 9 independent sub-features. NOT yet registered.

import { Module } from '@nestjs/common';

import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { AIRoutePlannerManager } from './managers/ai-route-planner.manager';
import { ConsensusModeManager } from './managers/consensus-mode.manager';
import { CostQualitySliderManager } from './managers/cost-quality-slider.manager';
import { EmbeddingRouterManager } from './managers/embedding-router.manager';
import { FineTunePreferenceManager } from './managers/fine-tune-preference.manager';
import { LatencyCircuitBreakerManager } from './managers/latency-circuit-breaker.manager';
import { MidStreamSwitcherManager } from './managers/mid-stream-switcher.manager';
import { MultiIntentSplitterManager } from './managers/multi-intent-splitter.manager';
import { PromptLengthGuardManager } from './managers/prompt-length-guard.manager';
import { RegionRouterManager } from './managers/region-router.manager';
import { SemanticIntentAnalyzerManager } from './managers/semantic-intent-analyzer.manager';

@Module({
  imports: [TunableSettingsModule],
  providers: [
    PromptLengthGuardManager,
    LatencyCircuitBreakerManager,
    MidStreamSwitcherManager,
    FineTunePreferenceManager,
    RegionRouterManager,
    MultiIntentSplitterManager,
    EmbeddingRouterManager,
    ConsensusModeManager,
    CostQualitySliderManager,
    SemanticIntentAnalyzerManager,
    AIRoutePlannerManager,
  ],
  exports: [
    PromptLengthGuardManager,
    LatencyCircuitBreakerManager,
    MidStreamSwitcherManager,
    FineTunePreferenceManager,
    RegionRouterManager,
    MultiIntentSplitterManager,
    EmbeddingRouterManager,
    ConsensusModeManager,
    CostQualitySliderManager,
    SemanticIntentAnalyzerManager,
    AIRoutePlannerManager,
  ],
})
export class IntelligenceModule {}
