import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { SmartRouterAssistantAddForm } from '@/components/admin/smart-router/smart-router-assistant-add-form';
import {
  ASSISTANT_MODEL_ROLE_FILE_WRITER,
  ASSISTANT_MODEL_ROLE_RESEARCH_GATE,
} from '@/types/smart-router-admin.types';

vi.mock('@/hooks/chat/use-available-models', () => ({
  useAvailableModels: () => ({
    groupedModels: [
      {
        provider: 'OLLAMA',
        label: 'Ollama (Connector)',
        models: [{ provider: 'OLLAMA', model: 'gpt-oss:120b', displayName: 'gpt-oss:120b' }],
      },
      {
        provider: 'OPENAI',
        label: 'OpenAI',
        models: [{ provider: 'OPENAI', model: 'gpt-5.1', displayName: 'gpt-5.1' }],
      },
    ],
    isLoading: false,
  }),
}));

const t = (key: string): string => key;
const picker = { name: 'smartRouterAdmin.entryForm.modelAlias' };
const submit = { name: 'smartRouterAdmin.assistant.addCandidateSubmit' };

describe('SmartRouterAssistantAddForm', () => {
  it('adds the model picked from the chat list under its router provider', async () => {
    const onAdd = vi.fn();
    const user = userEvent.setup();
    render(
      <SmartRouterAssistantAddForm
        role={ASSISTANT_MODEL_ROLE_RESEARCH_GATE}
        onAdd={onAdd}
        isPending={false}
        t={t}
      />,
    );

    expect(screen.getByRole('button', submit)).toBeDisabled();
    await user.click(screen.getByRole('combobox', picker));
    expect(screen.queryByText('gpt-5.1')).not.toBeInTheDocument();
    await user.click(screen.getByText('gpt-oss:120b'));
    await user.click(screen.getByRole('button', submit));

    expect(onAdd).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'OLLAMA_CLOUD', modelAlias: 'gpt-oss:120b' }),
    );
  });

  it('shows every connector for a role that can dial any of them', async () => {
    const user = userEvent.setup();
    render(
      <SmartRouterAssistantAddForm
        role={ASSISTANT_MODEL_ROLE_FILE_WRITER}
        onAdd={vi.fn()}
        isPending={false}
        t={t}
      />,
    );

    await user.click(screen.getByRole('combobox', picker));

    expect(screen.getByText('Ollama (Connector)')).toBeInTheDocument();
    expect(screen.getByText('OpenAI')).toBeInTheDocument();
    expect(screen.getByText('gpt-5.1')).toBeInTheDocument();
  });
});
