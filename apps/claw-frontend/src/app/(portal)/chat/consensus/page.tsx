'use client';

import { Layers } from 'lucide-react';

import { ConsensusModelBreakdown } from '@/components/chat/consensus-model-breakdown';
import { ConsensusSynthesisCard } from '@/components/chat/consensus-synthesis-card';
import { EffortNoticeLine } from '@/components/chat/effort-notice-line';
import { OrchestrationLabInfo } from '@/components/chat/orchestration/orchestration-lab-info';
import { OrchestrationPageShell } from '@/components/chat/orchestration/orchestration-page-shell';
import { ParallelModelSelector } from '@/components/chat/parallel-model-selector';
import { EmptyState } from '@/components/common/empty-state';
import { useConsensusPage } from '@/hooks/chat/use-consensus-page';

// Consensus Mode lab page — adopts the shared <OrchestrationPageShell>.
//
// The shell owns the gradient header, the single-model picker (the
// "lead" model), the prompt textarea, the submit button, the four
// output states (loading skeleton, live progress timeline, result,
// empty), and the error alert. The consensus-specific fleet picker
// (2-5 models) lives in the shell's `extraFieldsSlot`. The result
// column is the original ConsensusSynthesisCard + ConsensusModelBreakdown
// pair — only the surrounding chrome changed.
export default function ConsensusPage(): React.ReactElement {
  const {
    t,
    selectedModel,
    setSelectedModel,
    selectedModels,
    prompt,
    setPrompt,
    handleToggleModel,
    handleSend,
    isRunning,
    canSubmit,
    selectionError,
    synthesisMessage,
    handleViewInThread,
    stages,
    narration,
    hasProgress,
    errorMessage,
    composer,
    threadId,
  } = useConsensusPage();

  return (
    <OrchestrationPageShell
      conversationId={threadId}
      headerIcon={Layers}
      headerTitle={t('nav.consensusMode')}
      headerDescription={t('consensus.description')}
      selectedModel={selectedModel}
      onModelChange={setSelectedModel}
      prompt={prompt}
      onPromptChange={setPrompt}
      promptLabel={t('consensus.promptLabel')}
      promptPlaceholder={t('consensus.promptPlaceholder')}
      composer={composer}
      extraFieldsSlot={
        <ParallelModelSelector
          selectedModels={selectedModels}
          onToggleModel={handleToggleModel}
          selectionError={selectionError}
          t={t}
        />
      }
      onSubmit={handleSend}
      submitLabel={isRunning ? t('consensus.running') : t('consensus.sendPrompt')}
      isSubmitDisabled={!canSubmit}
      isPending={isRunning}
      hasProgress={hasProgress}
      stages={stages}
      narration={narration}
      resultSlot={
        synthesisMessage !== null ? (
          <>
            <ConsensusSynthesisCard
              synthesis={{
                finalAnswer: synthesisMessage.content,
                agreements: synthesisMessage.metadata.agreements,
                disagreements: synthesisMessage.metadata.disagreements,
                contradictions: synthesisMessage.metadata.contradictions,
                confidenceLevel: synthesisMessage.metadata.confidenceLevel,
                synthesisRationale: synthesisMessage.metadata.synthesisRationale,
                agreementScore: synthesisMessage.metadata.agreementScore,
              }}
              metadata={synthesisMessage.metadata}
              message={synthesisMessage.message}
              onViewInThread={handleViewInThread}
              t={t}
            />
            <EffortNoticeLine metadata={synthesisMessage.metadata} />
            <ConsensusModelBreakdown breakdown={synthesisMessage.metadata.modelBreakdown} t={t} />
          </>
        ) : null
      }
      emptySlot={
        <>
          <EmptyState
            icon={Layers}
            title={t('consensus.noResults')}
            description={t('consensus.description')}
          />
          <OrchestrationLabInfo
            goal={t('consensus.goal')}
            benefits={[t('consensus.benefit1'), t('consensus.benefit2'), t('consensus.benefit3')]}
            t={t}
          />
        </>
      }
      errorMessage={errorMessage}
      t={t}
    />
  );
}
