import { Separator } from '@/components/ui/separator';
import {
  ASSISTANT_MODEL_ROLE_DEEP_RESEARCH_WRITER,
  ASSISTANT_MODEL_ROLE_FILE_WRITER,
  ASSISTANT_MODEL_ROLE_HARNESS_COUNCIL,
  ASSISTANT_MODEL_ROLE_RESEARCH_GATE,
  ASSISTANT_MODEL_ROLE_RESEARCH_NOTES,
  ASSISTANT_MODEL_ROLE_RESEARCH_PLANNER,
  ASSISTANT_MODEL_ROLE_RESEARCH_VALIDATION,
  ASSISTANT_MODEL_ROLE_TTS_VOICE,
  ASSISTANT_MODEL_ROLE_VISION_HELPER,
  type SmartRouterAssistantTabProps,
} from '@/types/smart-router-admin.types';

import { SmartRouterAssistantRoleSection } from './smart-router-assistant-role-section';

/**
 * The small models that do jobs around an answer, each an admin choice:
 * - Harness council: several models asked IN PARALLEL whether a turn needs
 *   research, how deep and in which languages; the majority wins. When none
 *   answers in time, the research gate below decides alone.
 * - Research gate: decides whether and how a turn uses the web.
 * - Source comparison: finds sources that state the same or the opposite point,
 *   in any language (ADR-252). Empty means only sources with figures are checked.
 * - Deep research planner and notes: plan the searches and write a note per
 *   studied page. Empty means the code plans and pages stay plain sources.
 * - File writer: writes the content of an AI-generated file (F0, 2026-09-19;
 *   they were hard-coded and failed whenever the admin had not exposed them).
 * - Vision helper: describes an attached image when the chosen model cannot
 *   see (ADR-120 batch 5); the chosen model still writes the answer.
 * - Read-aloud voice: reads an assistant reply aloud (multimodal batch 9).
 *   Empty means "Read aloud" stays dimmed for everyone.
 */
export function SmartRouterAssistantTab({ t }: SmartRouterAssistantTabProps): React.ReactElement {
  return (
    <div className="space-y-8">
      <SmartRouterAssistantRoleSection
        role={ASSISTANT_MODEL_ROLE_HARNESS_COUNCIL}
        titleKey="smartRouterAdmin.assistant.harnessCouncilTitle"
        descriptionKey="smartRouterAdmin.assistant.harnessCouncilDescription"
        emptyKey="smartRouterAdmin.assistant.harnessCouncilEmpty"
        asksAllInParallel
        t={t}
      />
      <Separator />
      <SmartRouterAssistantRoleSection
        role={ASSISTANT_MODEL_ROLE_RESEARCH_GATE}
        titleKey="smartRouterAdmin.assistant.researchGateTitle"
        descriptionKey="smartRouterAdmin.assistant.researchGateDescription"
        emptyKey="smartRouterAdmin.assistant.emptyMeansDisabled"
        t={t}
      />
      <Separator />
      <SmartRouterAssistantRoleSection
        role={ASSISTANT_MODEL_ROLE_RESEARCH_VALIDATION}
        titleKey="smartRouterAdmin.assistant.researchValidationTitle"
        descriptionKey="smartRouterAdmin.assistant.researchValidationDescription"
        emptyKey="smartRouterAdmin.assistant.researchValidationEmpty"
        t={t}
      />
      <Separator />
      <SmartRouterAssistantRoleSection
        role={ASSISTANT_MODEL_ROLE_RESEARCH_PLANNER}
        titleKey="smartRouterAdmin.assistant.researchPlannerTitle"
        descriptionKey="smartRouterAdmin.assistant.researchPlannerDescription"
        emptyKey="smartRouterAdmin.assistant.researchPlannerEmpty"
        t={t}
      />
      <Separator />
      <SmartRouterAssistantRoleSection
        role={ASSISTANT_MODEL_ROLE_RESEARCH_NOTES}
        titleKey="smartRouterAdmin.assistant.researchNotesTitle"
        descriptionKey="smartRouterAdmin.assistant.researchNotesDescription"
        emptyKey="smartRouterAdmin.assistant.researchNotesEmpty"
        t={t}
      />
      <Separator />
      <SmartRouterAssistantRoleSection
        role={ASSISTANT_MODEL_ROLE_FILE_WRITER}
        titleKey="smartRouterAdmin.assistant.fileWriterTitle"
        descriptionKey="smartRouterAdmin.assistant.fileWriterDescription"
        emptyKey="smartRouterAdmin.assistant.fileWriterEmpty"
        t={t}
      />
      <Separator />
      <SmartRouterAssistantRoleSection
        role={ASSISTANT_MODEL_ROLE_DEEP_RESEARCH_WRITER}
        titleKey="smartRouterAdmin.assistant.deepResearchWriterTitle"
        descriptionKey="smartRouterAdmin.assistant.deepResearchWriterDescription"
        emptyKey="smartRouterAdmin.assistant.deepResearchWriterEmpty"
        t={t}
      />
      <Separator />
      <SmartRouterAssistantRoleSection
        role={ASSISTANT_MODEL_ROLE_VISION_HELPER}
        titleKey="smartRouterAdmin.assistant.visionHelperTitle"
        descriptionKey="smartRouterAdmin.assistant.visionHelperDescription"
        emptyKey="smartRouterAdmin.assistant.visionHelperEmpty"
        t={t}
      />
      <Separator />
      <SmartRouterAssistantRoleSection
        role={ASSISTANT_MODEL_ROLE_TTS_VOICE}
        titleKey="smartRouterAdmin.assistant.ttsVoiceTitle"
        descriptionKey="smartRouterAdmin.assistant.ttsVoiceDescription"
        emptyKey="smartRouterAdmin.assistant.ttsVoiceEmpty"
        t={t}
      />
    </div>
  );
}
