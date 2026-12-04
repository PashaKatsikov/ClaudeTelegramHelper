// Single-owner access control: only the Telegram user id from TELEGRAM_USER_ID
// (in .env) may use the bot. Everyone else is refused.
import { cfg } from './config'

export const ownerId = (): string => cfg.userId
export const isAllowed = (id: string): boolean => cfg.userId !== '' && id === cfg.userId

const lastDenied = new Map<string, number>()
/** Throttle "access denied" replies so a stranger cannot make the bot flood. */
export function shouldReplyDenied(id: string): boolean {
  const now = Date.now()
  if (now - (lastDenied.get(id) ?? 0) < 5000) return false
  lastDenied.set(id, now)
  return true
}
