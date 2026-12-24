import { z } from 'zod';

import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { ToolPermission } from '../../../common/enums/tool-permission.enum';
import { SLUG_PATTERN, TOOL_NAME_PATTERN } from '../../catalog/constants/catalog.constants';

export const connectionSlugSchema = z.string().regex(SLUG_PATTERN);

/** One tool or one risk class, never both and never neither. */
export const permissionBodySchema = z
  .strictObject({
    toolName: z.string().regex(TOOL_NAME_PATTERN).optional(),
    risk: z.enum(RiskLevel).optional(),
    permission: z.enum(ToolPermission),
    /** The second confirmation for "always allow" on a tool that can delete things. */
    confirmDestructive: z.boolean().default(false),
  })
  .refine((body) => (body.toolName === undefined) !== (body.risk === undefined), {
    message: 'give either toolName or risk',
  });

export type PermissionBody = z.infer<typeof permissionBodySchema>;
