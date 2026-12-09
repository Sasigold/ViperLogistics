/**
 * מצב החלונית: פתוחה או סגורה, והשיחה ששמורה בדפדפן לפי פרופיל.
 * החלונית יושבת ב-`AppLayout`, ולכן השיחה נשארת בזמן מעבר בין עמודים; רענון
 * הדף קורא אותה מחדש מ-localStorage.
 */
import { create } from 'zustand'
import { STORAGE_PREFIX, messagesFromStore, messagesToStore } from './assistant'
import type { ChatMessage } from './assistant'

interface PanelState {
  open: boolean
  setOpen: (open: boolean) => void
  toggle: () => void
}

/**
 * פתיחה קרה מהתראת הסיכום (`/?assistant=open`): נקרא כאן ולא רק ב-effect של
 * הכפתור, כי ההפניה של דף הבית (`HomeRoute`) רצה קודם ומוחקת את הפרמטר.
 */
const openedFromLink = () => {
  try {
    return new URLSearchParams(window.location.search).get('assistant') === 'open'
  } catch {
    return false
  }
}

export const useAssistantPanel = create<PanelState>((set) => ({
  open: openedFromLink(),
  setOpen: (open) => set({ open }),
  toggle: () => set((s) => ({ open: !s.open })),
}))

export function loadHistory(profileId: string): ChatMessage[] {
  try {
    return messagesFromStore(localStorage.getItem(STORAGE_PREFIX + profileId))
  } catch {
    return []
  }
}

export function saveHistory(profileId: string, messages: ChatMessage[]) {
  try {
    if (messages.length) localStorage.setItem(STORAGE_PREFIX + profileId, JSON.stringify(messagesToStore(messages)))
    else localStorage.removeItem(STORAGE_PREFIX + profileId)
  } catch {
    // אחסון מלא או חסום — השיחה נשארת בזיכרון עד רענון
  }
}

/** משתמש שיצא או התחלף: השיחות שלו לא נשארות במכשיר (`main.tsx`) */
export function clearAssistantHistory() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (k?.startsWith(STORAGE_PREFIX)) localStorage.removeItem(k)
    }
  } catch {
    // אין גישה לאחסון — אין מה לנקות
  }
  useAssistantPanel.getState().setOpen(false)
}
