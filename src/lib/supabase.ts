import { createClient } from '@supabase/supabase-js'

// A chave publishable/anon é feita para o navegador — ela NÃO é secreta.
// O que protege os dados é o RLS + as RPCs SECURITY DEFINER no Supabase.
// A service_role key nunca é usada por este app.
export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL ??
  'https://zqyflkfojbcfbgyxpytf.supabase.co'
export const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ??
  'sb_publishable_zZnAGwBK6zq0BzZHl3U-VA_SZrPNlLY'

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

export type EventRow = {
  id: string
  name: string
  description: string | null
  event_date: string | null
  gift_value: number | null
  drawn_at: string | null
  created_at: string
}

export type ParticipantRow = {
  id: string
  event_id: string
  name: string
  whatsapp: string | null
  token: string
  revealed_at: string | null
  created_at: string
}

export type RevealRow = {
  event_name: string
  event_date: string | null
  gift_value: number | null
  giver_name: string
  receiver_name: string | null
  is_drawn: boolean
}

export type MyEvent = { id: string; name: string; adminToken: string }

const MY_EVENTS_KEY = 'amigo-oculto:my-events'

export function loadMyEvents(): MyEvent[] {
  try {
    return JSON.parse(localStorage.getItem(MY_EVENTS_KEY) ?? '[]') as MyEvent[]
  } catch {
    return []
  }
}

export function saveMyEvent(ev: MyEvent) {
  const list = loadMyEvents().filter((e) => e.id !== ev.id)
  list.unshift(ev)
  localStorage.setItem(MY_EVENTS_KEY, JSON.stringify(list))
}

export function removeMyEvent(id: string) {
  localStorage.setItem(
    MY_EVENTS_KEY,
    JSON.stringify(loadMyEvents().filter((e) => e.id !== id)),
  )
}

export function adminTokenFor(eventId: string): string | null {
  return loadMyEvents().find((e) => e.id === eventId)?.adminToken ?? null
}
