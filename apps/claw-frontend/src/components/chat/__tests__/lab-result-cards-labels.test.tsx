import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { RepairResultCard } from '@/components/chat/repair-result-card';
import { RolePackResultCard } from '@/components/chat/role-pack-result-card';
import { RepairType, RolePackName } from '@/enums';
import { Locale } from '@/enums/locale.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';

const onViewInThread = (): void => undefined;

function translator(locale: Locale): (key: string) => string {
  const dictionary = getDictionary(locale);
  return (key) => resolveTranslation(dictionary, key);
}

describe.each(Object.values(Locale))('lab card badges are words, not codes [%s]', (locale) => {
  const t = translator(locale);

  it('Role pack: the team name', () => {
    render(
      <RolePackResultCard
        result={{
          content: 'x',
          metadata: { rolePack: true, pack: RolePackName.CodingTeam, members: [] },
        }}
        onViewInThread={onViewInThread}
        t={t}
      />,
    );
    expect(screen.getByText(t('rolePack.packCoding'))).toBeInTheDocument();
    expect(screen.queryByText('coding-team')).not.toBeInTheDocument();
  });

  it('Repair: every repair type', () => {
    render(
      <RepairResultCard
        result={{
          content: 'x',
          metadata: {
            repaired: true,
            repairTypes: Object.values(RepairType),
            repairProvider: 'GEMINI',
            repairModel: 'gemini-x',
          },
        }}
        onViewInThread={onViewInThread}
        t={t}
      />,
    );
    for (const type of Object.values(RepairType)) {
      expect(screen.getByText(t(`repair.${type.toLowerCase()}Label`))).toBeInTheDocument();
      expect(screen.queryByText(type)).not.toBeInTheDocument();
    }
  });
});
