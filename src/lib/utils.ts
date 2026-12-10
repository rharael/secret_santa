/** Utilidades: sorteio, WhatsApp, formatação. */

/** Embaralha com aleatoriedade criptográfica e garante um "derangement":
 *  ninguém tira a si mesmo. Para n >= 3 sempre existe um derangement. */
export function drawDerangement<T>(items: T[]): T[] {
  if (items.length < 3) throw new Error('São necessários ao menos 3 participantes.')
  const rand = (n: number) => {
    const buf = new Uint32Array(1)
    crypto.getRandomValues(buf)
    return buf[0] % n
  }
  for (let attempt = 0; attempt < 1000; attempt++) {
    const shuffled = [...items]
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = rand(i + 1)
      ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
    }
    if (shuffled.every((v, i) => v !== items[i])) return shuffled
  }
  throw new Error('Não foi possível gerar um sorteio válido. Tente novamente.')
}

/** Normaliza WhatsApp para só dígitos, com DDI 55 quando faltar. */
export function normalizeWhatsApp(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (!digits) return ''
  if (digits.startsWith('55') && digits.length >= 12) return digits
  if (digits.length === 10 || digits.length === 11) return `55${digits}`
  return digits
}

/** Formata (11) 98765-4321 quando possível; senão devolve como digitado. */
export function formatWhatsApp(raw: string | null): string {
  if (!raw) return '—'
  const d = raw.replace(/\D/g, '').replace(/^55/, '')
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return raw
}

export function revealUrl(token: string): string {
  return `${window.location.origin}${window.location.pathname}#/revelar/${token}`
}

export function waLink(phoneDigits: string, message: string): string {
  return `https://wa.me/${phoneDigits}?text=${encodeURIComponent(message)}`
}

export function waInviteMessage(eventName: string, name: string, link: string): string {
  return (
    `Oi, ${name}! 🎄 Você entrou no Amigo Oculto "${eventName}"! ` +
    `Clique no link para descobrir, em segredo, quem você tirou: ${link} 🤫🎁`
  )
}

export function formatBRL(value: number | null | undefined): string {
  if (value == null) return '—'
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value)
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return 'Data a combinar'
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  })
}

export function supabaseErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message: string }).message)
    if (msg.includes('Codigo de administrador invalido')) return 'Código de administrador inválido.'
    if (msg.includes('Evento ja sorteado')) return 'O evento já foi sorteado.'
    if (msg.includes('Sao necessarios ao menos 3')) return 'São necessários ao menos 3 participantes para sortear.'
    if (msg.includes('Ninguem pode tirar')) return 'Ninguém pode tirar a si mesmo.'
    return msg
  }
  return 'Ocorreu um erro inesperado. Tente novamente.'
}
