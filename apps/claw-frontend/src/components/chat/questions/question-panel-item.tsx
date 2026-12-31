import { Check } from 'lucide-react';

import { QuestionVoiceButton } from '@/components/chat/questions/question-voice-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { QuestionPanelItemProps } from '@/types/question-set.types';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

// One question of the panel. Options are toggle buttons, so Tab, Enter and Space work as everywhere and a
// screen reader says which are pressed. Every text takes its direction from itself (mixed languages).
export function QuestionPanelItem(props: QuestionPanelItemProps): React.ReactElement {
  const { item, draft } = props;
  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5" disabled={props.disabled}>
      <legend className="text-sm font-medium break-words" dir={resolveTextDirection(item.question)}>
        {item.question}
      </legend>
      <p className="text-muted-foreground text-xs">{props.hintLabel}</p>
      {item.options.map((option) => {
        const isPicked = draft.optionIds.includes(option.id);
        return (
          <Button
            key={option.id}
            type="button"
            variant="outline"
            aria-pressed={isPicked}
            className={cn(
              'h-auto min-h-9 w-full justify-start gap-2 px-3 py-1.5 text-start whitespace-normal',
              isPicked && 'border-primary bg-primary/10',
            )}
            onClick={() => props.onToggle(item, option.id)}
          >
            <Check className={cn('h-4 w-4 shrink-0', isPicked ? null : 'invisible')} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="break-words" dir={resolveTextDirection(option.label)}>
                {option.label}
              </span>
              {option.description === undefined ? null : (
                <span
                  className="text-muted-foreground text-xs font-normal break-words"
                  dir={resolveTextDirection(option.description)}
                >
                  {option.description}
                </span>
              )}
            </span>
            {option.recommended === true ? (
              <Badge variant="secondary" className="shrink-0">
                {props.recommendedLabel}
              </Badge>
            ) : null}
          </Button>
        );
      })}
      {item.allowOther ? (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Input
            value={draft.otherText}
            dir="auto"
            className="min-w-0 flex-1"
            maxLength={props.otherMaxChars}
            placeholder={props.otherPlaceholder}
            aria-label={`${props.otherLabel}: ${item.question}`}
            onChange={(event) => props.onOtherChange(item, event.target.value)}
          />
          <QuestionVoiceButton
            label={`${props.voiceLabel}: ${item.question}`}
            disabled={props.disabled}
            onTranscript={(words) => props.onVoice(item, words)}
            onPending={props.onVoicePending}
          />
        </div>
      ) : null}
    </fieldset>
  );
}
