import { MemoryType } from '../generated/prisma/enums.js';

/**
 * Regra padrão de desbloqueio inicial:
 * - `MEMORY` nasce desbloqueada (`true`)
 * - `CAPSULE` nasce trancada (`false`)
 */
export function getInitialMemoryUnlockState(type: MemoryType): boolean {
  return type === MemoryType.MEMORY;
}
