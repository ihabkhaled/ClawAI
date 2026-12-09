import { ResearchNumberField } from '@/components/research/governance/research-number-field';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  RESEARCH_DEPTH_LEVELS,
  RESEARCH_FALLBACK_DEPTHS,
  RESEARCH_LEVEL_PAGES_MAX,
  RESEARCH_LEVEL_PAGES_MIN,
  RESEARCH_LEVEL_QUERIES_MAX,
  RESEARCH_LEVEL_QUERIES_MIN,
} from '@/constants/research-governance.constants';
import type { ResearchSettingsCardProps } from '@/types/research-governance.types';

/** The level 5 switch, the cap for plans with no row and what each depth level may spend per run. */
export function ResearchDepthCard({
  t,
  controller,
}: ResearchSettingsCardProps): React.ReactElement | null {
  const { draft } = controller;
  if (draft === null) {
    return null;
  }
  return (
    <Card data-testid="research-depth-card">
      <CardHeader>
        <CardTitle>{t('researchGovernance.depth.title')}</CardTitle>
        <CardDescription>{t('researchGovernance.depth.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p id="research-level5-label" className="text-sm font-medium">
              {t('researchGovernance.depth.level5')}
            </p>
            <p className="text-muted-foreground text-xs">
              {t('researchGovernance.depth.level5Hint')}
            </p>
          </div>
          <Switch
            data-testid="research-level5-switch"
            aria-labelledby="research-level5-label"
            checked={draft.level5Enabled}
            onCheckedChange={(checked) => controller.change({ level5Enabled: checked })}
          />
        </div>
        {draft.mediaTranscriptionEnabled === undefined ? null : (
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium">{t('researchGovernance.depth.speech')}</p>
              <p className="text-muted-foreground text-xs">
                {t('researchGovernance.depth.speechHint')}
              </p>
            </div>
            <Switch
              aria-label={t('researchGovernance.depth.speech')}
              checked={draft.mediaTranscriptionEnabled}
              onCheckedChange={(checked) =>
                controller.change({ mediaTranscriptionEnabled: checked })
              }
            />
          </div>
        )}
        {draft.platformContentEnabled === undefined ? null : (
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium">{t('researchGovernance.depth.platformContent')}</p>
              <p className="text-muted-foreground text-xs">
                {t('researchGovernance.depth.platformContentHint')}
              </p>
            </div>
            <Switch
              aria-label={t('researchGovernance.depth.platformContent')}
              checked={draft.platformContentEnabled}
              onCheckedChange={(checked) => controller.change({ platformContentEnabled: checked })}
            />
          </div>
        )}
        <div className="flex max-w-xs flex-col gap-1">
          <label htmlFor="research-fallback-depth" className="text-sm font-medium">
            {t('researchGovernance.depth.fallback')}
          </label>
          <Select
            name="fallbackMaxDepth"
            value={String(draft.fallbackMaxDepth)}
            onValueChange={(value) => controller.change({ fallbackMaxDepth: Number(value) })}
          >
            <SelectTrigger id="research-fallback-depth">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RESEARCH_FALLBACK_DEPTHS.map((depth) => (
                <SelectItem key={depth} value={String(depth)}>
                  {t('researchGovernance.levelName', { level: depth })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {RESEARCH_DEPTH_LEVELS.map((level) => (
            <fieldset key={level} className="grid grid-cols-2 gap-2 rounded border p-3">
              <legend className="px-1 text-sm font-medium">
                {t('researchGovernance.levelName', { level })}
              </legend>
              <ResearchNumberField
                id={`research-level-${String(level)}-queries`}
                label={t('researchGovernance.depth.queries')}
                value={draft.levels.at(level)?.queries ?? ''}
                min={RESEARCH_LEVEL_QUERIES_MIN}
                max={RESEARCH_LEVEL_QUERIES_MAX}
                onChange={(queries) => controller.changeLevel(level, { queries })}
              />
              <ResearchNumberField
                id={`research-level-${String(level)}-pages`}
                label={t('researchGovernance.depth.pages')}
                value={draft.levels.at(level)?.pages ?? ''}
                min={RESEARCH_LEVEL_PAGES_MIN}
                max={RESEARCH_LEVEL_PAGES_MAX}
                onChange={(pages) => controller.changeLevel(level, { pages })}
              />
            </fieldset>
          ))}
        </div>
        <Button variant="outline" onClick={controller.resetLevels}>
          {t('researchGovernance.depth.reset')}
        </Button>
      </CardContent>
    </Card>
  );
}
