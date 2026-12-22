import { ArchiveOutputFormat } from '@claw/shared-types';
import { ArchiveTurnAction } from '../../../../common/enums';
import {
  buildArchivePlannerPrompt,
  fallbackArchivePlan,
  parseArchivePlan,
  targetFormatOf,
} from '../archive-planner.utility';

describe('parseArchivePlan', () => {
  it('reads the action and which password the new ZIP takes', () => {
    expect(parseArchivePlan('ok {"action":"REPACKAGE","newPassword":"SECRET_2"}')).toEqual({
      action: ArchiveTurnAction.REPACKAGE,
      newPassword: { kind: 'CANDIDATE', index: 1 },
    });
    expect(parseArchivePlan('{"action":"EXTRACT","newPassword":null}')?.newPassword).toEqual({
      kind: 'NONE',
    });
    expect(parseArchivePlan('{"action":"REPACKAGE","newPassword":"SAME"}')?.newPassword).toEqual({
      kind: 'SAME',
    });
  });

  it('never turns an unclear password into an open ZIP', () => {
    expect(parseArchivePlan('{"action":"REPACKAGE","newPassword":"hunter"}')?.newPassword).toEqual({
      kind: 'UNSPECIFIED',
    });
  });

  it.each(['', 'no json', '{"action":"DELETE"}', '{broken'])('refuses %j', (raw) => {
    expect(parseArchivePlan(raw)).toBeNull();
  });
});

describe('fallbackArchivePlan (no planner model answered)', () => {
  it.each([
    ['now make it .zip', ArchiveTurnAction.REPACKAGE],
    ['export the files from the 7z and compress them in .zip', ArchiveTurnAction.REPACKAGE],
    ['here is the password, extract it', ArchiveTurnAction.EXTRACT],
    ['فك الضغط عن الملف', ArchiveTurnAction.EXTRACT],
    ['thanks, that helps', ArchiveTurnAction.NONE],
  ])('reads %s', (message, action) => {
    expect(fallbackArchivePlan(message, false, 0).action).toBe(action);
  });

  it('asks for a password rather than make an open ZIP when protection was asked', () => {
    expect(fallbackArchivePlan('zip it with a password', false, 0).newPassword).toEqual({
      kind: 'UNSPECIFIED',
    });
  });
});

describe('buildArchivePlannerPrompt', () => {
  it('carries only the masked text', () => {
    const prompt = buildArchivePlannerPrompt({
      filename: 'a.7z',
      locked: true,
      attachedNow: true,
      previousResult: null,
      latest: 'password SECRET_1',
      earlier: [],
    });

    expect(prompt).toContain('password SECRET_1');
    expect(prompt).toContain('Password protected: yes');
  });
});

describe('the format of the new archive', () => {
  it.each([
    ['make it .zip', ArchiveOutputFormat.ZIP],
    ['convert report.rar to 7z', ArchiveOutputFormat.SEVEN_ZIP],
    ['give me the files as a 7-zip', ArchiveOutputFormat.SEVEN_ZIP],
    ['حوّله إلى 7z', ArchiveOutputFormat.SEVEN_ZIP],
    ['now make it a rar', ArchiveOutputFormat.UNSUPPORTED],
    ['convert it to tar.gz', ArchiveOutputFormat.UNSUPPORTED],
    ['extract report.rar', undefined],
    ['export the files from the 7z', undefined],
    ['what is in the rar?', undefined],
  ])('reads "%s"', (text, format) => {
    expect(targetFormatOf(text)).toBe(format);
  });

  it('notes a zip that Windows Explorer must open', () => {
    expect(
      fallbackArchivePlan('make a zip with password that opens in Windows Explorer', false, 1),
    ).toMatchObject({ format: ArchiveOutputFormat.ZIP, windowsCompatible: true });
    expect(fallbackArchivePlan('make a zip with a password', false, 1)).not.toHaveProperty(
      'windowsCompatible',
    );
  });

  it.each([
    ['"7Z"', ArchiveOutputFormat.SEVEN_ZIP],
    ['"ZIP"', ArchiveOutputFormat.ZIP],
    ['"OTHER"', ArchiveOutputFormat.UNSUPPORTED],
    ['"RAR"', ArchiveOutputFormat.UNSUPPORTED],
    ['null', undefined],
  ])('takes the planner format %s', (value, format) => {
    const plan = parseArchivePlan(
      `{"action":"REPACKAGE","newPassword":null,"format":${value},"windowsCompatible":false}`,
    );

    expect(plan?.format).toBe(format);
    expect(plan).not.toHaveProperty('windowsCompatible');
  });
});
