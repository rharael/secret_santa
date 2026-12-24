import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import {
  adminTokenFor,
  clearMasterCode,
  loadMasterCode,
  loadMyEvents,
  removeMyEvent,
  saveMasterCode,
  saveMyEvent,
  supabase,
  type AdminEventRow,
  type AdminParticipantRow,
  type EventRow,
  type MyEvent,
  type ParticipantRow,
  type RevealRow,
} from './lib/supabase'
import {
  drawDerangement,
  formatBRL,
  formatDate,
  formatWhatsApp,
  normalizeWhatsApp,
  revealUrl,
  supabaseErrorMessage,
  waInviteMessage,
  waLink,
} from './lib/utils'

/* ------------------------------------------------------------------ rotas */
type Route =
  | { name: 'home' }
  | { name: 'event'; id: string }
  | { name: 'reveal'; token: string }
  | { name: 'admin' }

function parseRoute(): Route {
  const hash = window.location.hash.replace(/^#\/?/, '')
  const [seg, param] = hash.split('/')
  if (seg === 'evento' && param) return { name: 'event', id: param }
  if (seg === 'revelar' && param) return { name: 'reveal', token: param }
  if (seg === 'admin') return { name: 'admin' }
  return { name: 'home' }
}

function go(path: string) {
  window.location.hash = `#${path}`
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
      return true
    } catch {
      return false
    }
  }
}

/* -------------------------------------------------------------------- app */
export default function App() {
  const [route, setRoute] = useState<Route>(parseRoute)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    const onHash = () => setRoute(parseRoute())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 3200)
  }, [])

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="#/">
            <span className="brand-mark" aria-hidden>🎄</span>
            <span>
              <span className="brand-name">Amigo Oculto</span>
              <br />
              <span className="brand-sub">sorteio secreto, sem papelzinho</span>
            </span>
          </a>
          <nav className="topbar-nav" aria-label="Navegação principal">
            <a className="topbar-link" href="#/">Meus eventos</a>
            <a className="topbar-link" href="#/admin">Administrador</a>
          </nav>
        </div>
      </header>

      <main className="container">
        {route.name === 'home' && <Home showToast={showToast} />}
        {route.name === 'event' && <EventDashboard eventId={route.id} showToast={showToast} />}
        {route.name === 'reveal' && <RevealPage token={route.token} />}
        {route.name === 'admin' && <AdminPage showToast={showToast} />}
        <p className="footer">
          🎅 O sorteio é secreto de verdade: nem o organizador consegue ver quem tirou quem.
          <br />
          Cada participante recebe um link único — só ele vê o nome que tirou.
        </p>
      </main>

      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  )
}

/* ------------------------------------------------------------------- home */
function Home({ showToast }: { showToast: (m: string) => void }) {
  const [myEvents, setMyEvents] = useState<MyEvent[]>(loadMyEvents)
  const [events, setEvents] = useState<EventRow[]>([])
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState<{ id: string; name: string; adminToken: string } | null>(null)

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [eventDate, setEventDate] = useState('')
  const [giftValue, setGiftValue] = useState('25')

  const [openId, setOpenId] = useState('')
  const [openCode, setOpenCode] = useState('')

  const refresh = useCallback(async () => {
    const mine = loadMyEvents()
    setMyEvents(mine)
    if (mine.length === 0) {
      setEvents([])
      setCounts({})
      return
    }
    setLoading(true)
    const { data } = await supabase
      .from('events')
      .select('*')
      .in('id', mine.map((e) => e.id))
      .order('created_at', { ascending: false })
    const rows = (data ?? []) as EventRow[]
    setEvents(rows)
    const { data: parts } = await supabase
      .from('participants')
      .select('event_id')
      .in('event_id', mine.map((e) => e.id))
    const c: Record<string, number> = {}
    for (const p of (parts ?? []) as { event_id: string }[]) c[p.event_id] = (c[p.event_id] ?? 0) + 1
    setCounts(c)
    setLoading(false)
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setCreating(true)
    const adminCode = crypto.randomUUID()
    const { data, error } = await supabase.rpc('create_event', {
      p_name: name.trim(),
      p_description: description.trim() || null,
      p_event_date: eventDate || null,
      p_gift_value: Number(giftValue) || 25,
      p_admin_code: adminCode,
    })
    setCreating(false)
    if (error) {
      showToast(supabaseErrorMessage(error))
      return
    }
    const row = (data as { event_id: string; admin_token: string }[] | null)?.[0]
    if (!row) {
      showToast('Não foi possível criar o evento. Tente novamente.')
      return
    }
    saveMyEvent({ id: row.event_id, name: name.trim(), adminToken: row.admin_token })
    setCreated({ id: row.event_id, name: name.trim(), adminToken: row.admin_token })
    setName('')
    setDescription('')
    setEventDate('')
    setGiftValue('25')
    await refresh()
  }

  function handleOpenExisting(e: React.FormEvent) {
    e.preventDefault()
    if (!openId.trim() || !openCode.trim()) return
    saveMyEvent({ id: openId.trim(), name: 'Evento', adminToken: openCode.trim() })
    go(`/evento/${openId.trim()}`)
  }

  return (
    <>
      <section className="hero">
        <div className="hero-emoji" aria-hidden>🎄🎁✨</div>
        <h1>Amigo Oculto sem papelzinho</h1>
        <p>
          Crie o evento, cadastre as pessoas com o WhatsApp, sorteie em segredo e
          envie a cada um um link único — só aquela pessoa vê quem ela tirou.
        </p>
      </section>

      {created && (
        <section className="card" aria-live="polite">
          <h2>🎉 Evento criado: {created.name}</h2>
          <p className="hint">
            Guarde o seu <strong>código de organizador</strong> — ele é a única chave
            para gerenciar este evento. Ele fica salvo neste navegador, mas anote
            também em um lugar seguro. Sem ele, não dá para adicionar pessoas nem sortear.
          </p>
          <div className="alert alert-gold">
            Código de organizador: <code>{created.adminToken}</code>
          </div>
          <div className="actions">
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              onClick={async () => {
                if (await copyText(created.adminToken)) showToast('Código copiado!')
              }}
            >
              📋 Copiar código
            </button>
            <button className="btn btn-primary btn-sm" type="button" onClick={() => go(`/evento/${created.id}`)}>
              Ir para o evento →
            </button>
          </div>
        </section>
      )}

      <div className="grid grid-2">
        <section className="card">
          <h2>✨ Criar um evento</h2>
          <p className="hint">Você pode criar quantos eventos quiser — um por família, amigos, trabalho...</p>
          <form onSubmit={handleCreate}>
            <div className="field">
              <label htmlFor="ev-name">Nome do evento <span className="required">*</span></label>
              <input
                id="ev-name" value={name} onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Amigo Oculto da Família 2026" maxLength={120} required
              />
            </div>
            <div className="field">
              <label htmlFor="ev-desc">Descrição</label>
              <textarea
                id="ev-desc" value={description} onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex.: Troca de presentes na ceia de Natal" rows={2} maxLength={300}
              />
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="ev-date">Data do evento</label>
                <input id="ev-date" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="ev-value">Valor sugerido (R$)</label>
                <input
                  id="ev-value" type="number" min={0} step="0.01" value={giftValue}
                  onChange={(e) => setGiftValue(e.target.value)}
                />
              </div>
            </div>
            <button className="btn btn-primary btn-block" type="submit" disabled={creating}>
              {creating ? 'Criando...' : '🎄 Criar evento'}
            </button>
          </form>
        </section>

        <section className="card">
          <h2>🎁 Meus eventos</h2>
          <p className="hint">Eventos criados ou abertos neste navegador.</p>
          {loading && <div className="spinner" aria-label="Carregando" />}
          {!loading && myEvents.length === 0 && (
            <div className="empty">
              <div className="big" aria-hidden>🎅</div>
              <p>Nenhum evento ainda.<br />Crie o primeiro ao lado!</p>
            </div>
          )}
          <ul className="list">
            {events.map((ev) => (
              <li className="list-item" key={ev.id}>
                <div>
                  <div className="title">{ev.name}</div>
                  <div className="meta">
                    {counts[ev.id] ?? 0} {(counts[ev.id] ?? 0) === 1 ? 'pessoa' : 'pessoas'}
                    {' · '}{formatDate(ev.event_date)}
                    {' · '}sugestão {formatBRL(Number(ev.gift_value))}
                  </div>
                </div>
                <div className="person-links">
                  <span className={ev.drawn_at ? 'badge badge-drawn' : 'badge badge-draft'}>
                    {ev.drawn_at ? '✓ sorteado' : 'rascunho'}
                  </span>
                  <button className="btn btn-green btn-sm" type="button" onClick={() => go(`/evento/${ev.id}`)}>
                    Abrir
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {myEvents.length > events.length && (
            <p className="hint" style={{ marginTop: 12 }}>
              Alguns eventos salvos neste navegador não foram encontrados no banco
              (talvez o banco ainda não tenha sido criado — veja o README).
            </p>
          )}

          <h3 style={{ marginTop: 24 }}>Já tenho um evento</h3>
          <p className="hint">Abrir um evento criado em outro navegador com o ID e o código de organizador.</p>
          <form onSubmit={handleOpenExisting}>
            <div className="field">
              <label htmlFor="open-id">ID do evento</label>
              <input id="open-id" value={openId} onChange={(e) => setOpenId(e.target.value)} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
            </div>
            <div className="field">
              <label htmlFor="open-code">Código de organizador</label>
              <input id="open-code" value={openCode} onChange={(e) => setOpenCode(e.target.value)} placeholder="Código gerado na criação" />
            </div>
            <button className="btn btn-ghost btn-block" type="submit">Abrir evento</button>
          </form>
          <p className="hint" style={{ marginTop: 16 }}>
            É o administrador do site? <a href="#/admin">Abrir a área do administrador →</a>
          </p>
        </section>
      </div>

      <section className="card">
        <h2>Como funciona</h2>
        <div className="steps">
          <div className="step"><span className="step-num">1</span><p><strong>Crie o evento</strong> — nome, data e valor sugerido do presente (padrão R$ 25).</p></div>
          <div className="step"><span className="step-num">2</span><p><strong>Cadastre as pessoas</strong> — nome e WhatsApp. São necessários ao menos 3 participantes.</p></div>
          <div className="step"><span className="step-num">3</span><p><strong>Sorteie</strong> — ninguém tira a si mesmo e todo mundo dá e recebe exatamente um presente.</p></div>
          <div className="step"><span className="step-num">4</span><p><strong>Envie os links no WhatsApp</strong> — cada pessoa recebe um link único e secreto. Toque no botão verde para abrir a conversa já com a mensagem pronta. O app não envia mensagens sozinho: é você quem toca em enviar.</p></div>
        </div>
        <div className="alert alert-green">
          🔒 <strong>Segredo garantido:</strong> o resultado do sorteio fica guardado no banco
          de um jeito que nem o organizador consegue ver quem tirou quem. O painel mostra
          apenas quantas pessoas já abriram o link — nunca os pares.
        </div>
      </section>
    </>
  )
}

/* ---------------------------------------------------------- painel do evento */
function EventDashboard({ eventId, showToast }: { eventId: string; showToast: (m: string) => void }) {
  const [event, setEvent] = useState<EventRow | null>(null)
  const [participants, setParticipants] = useState<ParticipantRow[]>([])
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [adminToken, setAdminToken] = useState<string | null>(() => adminTokenFor(eventId))
  const [codeInput, setCodeInput] = useState('')
  const [pName, setPName] = useState('')
  const [pPhone, setPPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmRedraw, setConfirmRedraw] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)

  const drawn = Boolean(event?.drawn_at)
  const revealedCount = participants.filter((p) => p.revealed_at).length

  const refresh = useCallback(async () => {
    const { data, error } = await supabase.from('events').select('*').eq('id', eventId).maybeSingle()
    if (error || !data) {
      setNotFound(true)
      setLoading(false)
      return
    }
    setEvent(data as EventRow)
    const { data: parts } = await supabase
      .from('participants')
      .select('*')
      .eq('event_id', eventId)
      .order('created_at', { ascending: true })
    setParticipants((parts ?? []) as ParticipantRow[])
    setLoading(false)
  }, [eventId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault()
    if (!adminToken || !pName.trim()) return
    // Proteção contra duplicado: se a rede cair depois de salvar e o
    // organizador cadastrar de novo, a mesma pessoa entraria duas vezes
    // no sorteio. Mesmo nome + mesmo WhatsApp (ou os dois sem) = já está.
    const newWhatsApp = normalizeWhatsApp(pPhone) || null
    const duplicate = participants.some(
      (p) =>
        p.name.trim().toLowerCase() === pName.trim().toLowerCase() &&
        (normalizeWhatsApp(p.whatsapp ?? '') || null) === newWhatsApp,
    )
    if (duplicate) {
      showToast('Essa pessoa já está cadastrada neste evento. Se for outra pessoa com o mesmo nome, diferencie no nome (ex.: Maria (tia)).')
      return
    }
    setBusy(true)
    const { error } = await supabase.rpc('add_participant', {
      p_event_id: eventId,
      p_admin_token: adminToken,
      p_name: pName.trim(),
      p_whatsapp: normalizeWhatsApp(pPhone) || null,
    })
    setBusy(false)
    if (error) {
      showToast(supabaseErrorMessage(error))
      return
    }
    setPName('')
    setPPhone('')
    showToast('Pessoa adicionada!')
    await refresh()
  }

  async function handleRemove(id: string) {
    if (!adminToken) return
    setBusy(true)
    const { error } = await supabase.rpc('remove_participant', {
      p_event_id: eventId,
      p_admin_token: adminToken,
      p_participant_id: id,
    })
    setBusy(false)
    setConfirmRemove(null)
    if (error) {
      showToast(supabaseErrorMessage(error))
      return
    }
    showToast('Pessoa removida.')
    await refresh()
  }

  async function handleDraw() {
    if (!adminToken || participants.length < 3) return
    setBusy(true)
    try {
      const receivers = drawDerangement(participants)
      const pairs = participants.map((p, i) => ({ giver_id: p.id, receiver_id: receivers[i].id }))
      const { error } = await supabase.rpc('save_assignments', {
        p_event_id: eventId,
        p_admin_token: adminToken,
        p_pairs: pairs,
      })
      if (error) throw error
      showToast('🎄 Sorteio realizado! Agora envie os links.')
      setConfirmRedraw(false)
      await refresh()
    } catch (err) {
      showToast(supabaseErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function copyAllLinks() {
    const lines = participants.map((p) => `${p.name} — ${revealUrl(p.token)}`)
    if (await copyText(lines.join('\n'))) showToast('Todos os links copiados!')
    else showToast('Não foi possível copiar. Copie os links um a um.')
  }

  if (loading) return <div className="spinner" aria-label="Carregando evento" />
  if (notFound || !event) {
    return (
      <section className="card center">
        <div className="empty"><div className="big" aria-hidden>🔍</div>
          <h2>Evento não encontrado</h2>
          <p>Verifique se o banco foi criado (veja o README) e se o link está correto.</p>
          <a className="btn btn-primary" href="#/">Voltar para o início</a>
        </div>
      </section>
    )
  }

  if (!adminToken) {
    return (
      <section className="card">
        <h2>🔐 {event.name}</h2>
        <p className="hint">Para gerenciar este evento, informe o código de organizador gerado na criação.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (!codeInput.trim()) return
            saveMyEvent({ id: event.id, name: event.name, adminToken: codeInput.trim() })
            setAdminToken(codeInput.trim())
          }}
        >
          <div className="field">
            <label htmlFor="admin-code">Código de organizador</label>
            <input id="admin-code" value={codeInput} onChange={(e) => setCodeInput(e.target.value)} placeholder="Cole o código aqui" />
          </div>
          <button className="btn btn-primary btn-block" type="submit">Entrar no painel</button>
        </form>
        <div className="actions"><a className="btn btn-ghost" href="#/">← Voltar</a></div>
      </section>
    )
  }

  return (
    <>
      <section className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div>
            <h2>🎄 {event.name}</h2>
            <p className="hint">
              {event.description ? `${event.description} · ` : ''}
              {formatDate(event.event_date)} · sugestão de presente: {formatBRL(Number(event.gift_value))}
            </p>
            <p className="hint">
              {participants.length} {(participants.length === 1 ? 'pessoa' : 'pessoas')}
              {drawn && ` · ${revealedCount} já ${revealedCount === 1 ? 'viu' : 'viram'} quem ${revealedCount === 1 ? 'tirou' : 'tiraram'}`}
            </p>
          </div>
          <span className={drawn ? 'badge badge-drawn' : 'badge badge-draft'}>
            {drawn ? '✓ sorteado' : 'rascunho'}
          </span>
        </div>

        <div className="alert alert-gold">
          🔒 <strong>Ninguém vê os pares — nem você.</strong> Depois do sorteio, o painel
          mostra apenas quem já abriu o próprio link. O resultado de cada pessoa só aparece no link dela.
        </div>

        <div className="actions">
          <button
            className="btn btn-primary" type="button" disabled={busy || participants.length < 3}
            onClick={() => (drawn ? setConfirmRedraw(true) : void handleDraw())}
          >
            {busy ? 'Sorteando...' : drawn ? '🔀 Sortear novamente' : '🎲 Sortear agora'}
          </button>
          {drawn && (
            <button className="btn btn-ghost" type="button" onClick={() => void copyAllLinks()}>
              📋 Copiar todos os links
            </button>
          )}
          <button className="btn btn-ghost" type="button" onClick={() => void refresh()}>↻ Atualizar</button>
          <button
            className="btn btn-ghost" type="button"
            onClick={() => { removeMyEvent(eventId); go('/') }}
          >
            Sair deste evento
          </button>
        </div>
        {participants.length < 3 && (
          <p className="hint" style={{ marginTop: 10 }}>
            Faltam {3 - participants.length} {3 - participants.length === 1 ? 'pessoa' : 'pessoas'} para poder sortear (mínimo de 3).
          </p>
        )}
      </section>

      {!drawn && (
        <section className="card">
          <h2>➕ Adicionar participante</h2>
          <form onSubmit={handleAdd}>
            <div className="field-row">
              <div className="field">
                <label htmlFor="p-name">Nome <span className="required">*</span></label>
                <input id="p-name" value={pName} onChange={(e) => setPName(e.target.value)} placeholder="Ex.: Maria Silva" maxLength={120} required />
              </div>
              <div className="field">
                <label htmlFor="p-phone">WhatsApp</label>
                <input id="p-phone" value={pPhone} onChange={(e) => setPPhone(e.target.value)} placeholder="(11) 98765-4321" inputMode="tel" />
              </div>
            </div>
            <button className="btn btn-green btn-block" type="submit" disabled={busy || !pName.trim()}>
              {busy ? 'Adicionando...' : 'Adicionar pessoa'}
            </button>
          </form>
        </section>
      )}

      <section className="card">
        <h2>👥 Participantes ({participants.length})</h2>
        {participants.length === 0 ? (
          <div className="empty">
            <div className="big" aria-hidden>🎅</div>
            <p>Ninguém aqui ainda.<br />Adicione a primeira pessoa acima!</p>
          </div>
        ) : (
          <ul className="list">
            {participants.map((p) => {
              const link = revealUrl(p.token)
              return (
                <li className="list-item" key={p.id} style={{ flexWrap: 'wrap' }}>
                  <div className="person">
                    <span className="avatar" aria-hidden>{p.name.trim().charAt(0).toUpperCase()}</span>
                    <div>
                      <div className="name">{p.name}</div>
                      <div className="meta">
                        📱 {formatWhatsApp(p.whatsapp)}
                        {drawn && (
                          <>
                            {' · '}
                            {p.revealed_at
                              ? <span className="badge badge-seen">✓ já viu quem tirou</span>
                              : <span className="badge badge-wait">ainda não viu</span>}
                          </>
                        )}
                      </div>
                      {drawn && (
                        <div className="link-box">
                          <code>{link}</code>
                          <span className="link-box-label">🔗 Link secreto</span>
                          <button
                            className="btn btn-ghost btn-sm" type="button"
                            onClick={async () => { if (await copyText(link)) showToast(`Link de ${p.name} copiado!`) }}
                          >
                            📋 Copiar
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="person-links">
                    {drawn && p.whatsapp && (
                      <a
                        className="btn btn-green btn-sm" target="_blank" rel="noreferrer"
                        href={waLink(normalizeWhatsApp(p.whatsapp), waInviteMessage(event.name, p.name, link))}
                      >
                        💬 Enviar no WhatsApp
                      </a>
                    )}
                    {drawn && !p.whatsapp && (
                      <span className="pill">Sem WhatsApp — copie o link</span>
                    )}
                    {!drawn && (
                      <button className="btn btn-danger btn-sm" type="button" onClick={() => setConfirmRemove(p.id)}>
                        Remover
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {drawn && (
          <p className="hint" style={{ marginTop: 14 }}>
            💬 O botão verde abre o WhatsApp com a mensagem pronta — é você quem toca em
            enviar. O site não manda mensagens sozinho.
          </p>
        )}
      </section>

      {confirmRedraw && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Confirmar novo sorteio">
          <div className="modal">
            <h3>🔀 Sortear novamente?</h3>
            <p>
              Um novo sorteio <strong>invalida o resultado anterior</strong>: os links continuam
              os mesmos, mas passam a mostrar os novos pares. Quem já viu o resultado antigo
              vai ver o novo ao abrir o link de novo. Avise as pessoas para abrirem o link só depois do novo sorteio.
            </p>
            <div className="actions">
              <button className="btn btn-primary" type="button" disabled={busy} onClick={() => void handleDraw()}>
                Sim, sortear novamente
              </button>
              <button className="btn btn-ghost" type="button" onClick={() => setConfirmRedraw(false)}>Cancelar</button>
            </div>
          </div>
        </div>
      )}

      {confirmRemove && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Confirmar remoção">
          <div className="modal">
            <h3>Remover participante?</h3>
            <p>Essa pessoa não vai participar do sorteio. Dá para adicioná-la de novo depois, se mudar de ideia.</p>
            <div className="actions">
              <button className="btn btn-danger" type="button" disabled={busy} onClick={() => void handleRemove(confirmRemove)}>
                Sim, remover
              </button>
              <button className="btn btn-ghost" type="button" onClick={() => setConfirmRemove(null)}>Cancelar</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

/* ------------------------------------------------------------ administrador */
/* Área do administrador: com o código mestre, lista TODOS os eventos do
   banco (inclusive os criados em outro navegador ou cujo código de
   organizador foi perdido) e permite apagar qualquer um deles. Apagar um
   evento apaga também seus participantes e o sorteio. O resultado do
   sorteio (quem tirou quem) nunca é exibido — nem aqui. */
function AdminPage({ showToast }: { showToast: (m: string) => void }) {
  const [masterCode, setMasterCode] = useState<string | null>(() => loadMasterCode())
  const [codeInput, setCodeInput] = useState('')
  const [events, setEvents] = useState<AdminEventRow[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<AdminEventRow | null>(null)
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null)
  const [adminParticipants, setAdminParticipants] = useState<Record<string, AdminParticipantRow[]>>({})
  const [loadingParticipants, setLoadingParticipants] = useState(false)

  async function loadParticipants(ev: AdminEventRow, code: string) {
    setLoadingParticipants(true)
    const { data, error } = await supabase.rpc('admin_list_participants', {
      p_event_id: ev.event_id,
      p_admin_code: code,
    })
    setLoadingParticipants(false)
    if (error) {
      showToast(supabaseErrorMessage(error))
      return
    }
    setAdminParticipants((prev) => ({ ...prev, [ev.event_id]: (data ?? []) as AdminParticipantRow[] }))
  }

  async function togglePeople(ev: AdminEventRow) {
    if (!masterCode) return
    if (expandedEventId === ev.event_id) {
      setExpandedEventId(null)
      return
    }
    setExpandedEventId(ev.event_id)
    if (!adminParticipants[ev.event_id]) await loadParticipants(ev, masterCode)
  }

  async function copyAllAdminLinks(ev: AdminEventRow) {
    const people = adminParticipants[ev.event_id] ?? []
    const lines = people.map((p) => `${p.participant_name} — ${revealUrl(p.participant_token)}`)
    if (await copyText(lines.join('\n'))) showToast('Todos os links copiados!')
    else showToast('Não foi possível copiar. Copie os links um a um.')
  }

  const refresh = useCallback(async (code: string) => {
    setLoading(true)
    const { data, error } = await supabase.rpc('admin_list_events', { p_admin_code: code })
    setLoading(false)
    if (error) {
      showToast(supabaseErrorMessage(error))
      return false
    }
    setEvents((data ?? []) as AdminEventRow[])
    return true
  }, [showToast])

  useEffect(() => {
    if (masterCode) void refresh(masterCode)
  }, [masterCode, refresh])

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault()
    const code = codeInput.trim()
    if (!code) return
    if (await refresh(code)) {
      saveMasterCode(code)
      setMasterCode(code)
      setCodeInput('')
    }
  }

  async function handleDelete() {
    if (!masterCode || !confirmDelete) return
    setBusy(true)
    const { error } = await supabase.rpc('admin_delete_event', {
      p_event_id: confirmDelete.event_id,
      p_admin_code: masterCode,
    })
    setBusy(false)
    if (error) {
      showToast(supabaseErrorMessage(error))
      setConfirmDelete(null)
      return
    }
    showToast(`Evento "${confirmDelete.event_name}" apagado.`)
    setConfirmDelete(null)
    await refresh(masterCode)
  }

  function handleLogout() {
    clearMasterCode()
    setMasterCode(null)
    setEvents([])
  }

  if (!masterCode) {
    return (
      <section className="card">
        <h2>🔐 Área do administrador</h2>
        <p className="hint">
          Com o código mestre você vê todos os eventos do site e pode apagar
          qualquer um deles — sem precisar entrar no banco de dados.
        </p>
        <form onSubmit={handleLogin}>
          <div className="field">
            <label htmlFor="master-code">Código mestre de administrador</label>
            <input
              id="master-code" value={codeInput} onChange={(e) => setCodeInput(e.target.value)}
              placeholder="XXXX-XXXX-XXXX-XXXX" autoComplete="off"
            />
          </div>
          <button className="btn btn-primary btn-block" type="submit">Entrar</button>
        </form>
        <div className="actions"><a className="btn btn-ghost" href="#/">← Voltar</a></div>
      </section>
    )
  }

  return (
    <>
      <section className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div>
            <h2>🛠️ Todos os eventos ({events.length})</h2>
            <p className="hint">
              Você está na área do administrador. Toque em “Ver pessoas” num evento
              para ver quem participa e copiar ou reenviar o link secreto de cada
              um — sem ver quem tirou quem. Dá para apagar qualquer evento da lista:
              apagar remove também os participantes e o sorteio dele.
            </p>
          </div>
          <button className="btn btn-ghost btn-sm" type="button" onClick={handleLogout}>Sair da área do administrador</button>
        </div>
        {loading && <div className="spinner" aria-label="Carregando eventos" />}
        {!loading && events.length === 0 && (
          <div className="empty">
            <div className="big" aria-hidden>🎅</div>
            <p>Nenhum evento no banco.<br />Crie o primeiro na página inicial!</p>
          </div>
        )}
        <ul className="list">
          {events.map((ev) => {
            const expanded = expandedEventId === ev.event_id
            const people = adminParticipants[ev.event_id] ?? []
            return (
              <Fragment key={ev.event_id}>
                <li className="list-item">
                  <div>
                    <div className="title">{ev.event_name}</div>
                    <div className="meta">
                      {ev.participant_count} {(ev.participant_count === 1 ? 'pessoa' : 'pessoas')}
                      {' · '}{formatDate(ev.event_date)}
                      {' · '}sugestão {formatBRL(Number(ev.gift_value))}
                    </div>
                  </div>
                  <div className="person-links">
                    <span className={ev.drawn_at ? 'badge badge-drawn' : 'badge badge-draft'}>
                      {ev.drawn_at ? '✓ sorteado' : 'rascunho'}
                    </span>
                    <button className="btn btn-ghost btn-sm" type="button" onClick={() => void togglePeople(ev)}>
                      {expanded ? 'Ocultar pessoas' : '👥 Ver pessoas'}
                    </button>
                    <button className="btn btn-danger btn-sm" type="button" onClick={() => setConfirmDelete(ev)}>
                      Apagar
                    </button>
                  </div>
                </li>
                {expanded && (
                  <li className="list-item" style={{ flexWrap: 'wrap', background: 'var(--surface-muted, #faf7ef)' }}>
                    <div style={{ width: '100%' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                        <strong>👥 Participantes ({people.length})</strong>
                        {ev.drawn_at && people.length > 0 && (
                          <button className="btn btn-ghost btn-sm" type="button" onClick={() => void copyAllAdminLinks(ev)}>
                            📋 Copiar todos os links
                          </button>
                        )}
                      </div>
                      <p className="hint" style={{ marginTop: 6 }}>
                        🔒 Os links são os mesmos de antes. Abrir um link só mostra o resultado
                        daquela pessoa — nem aqui aparece quem ela tirou.
                        {!ev.drawn_at && ' O sorteio ainda não aconteceu, então ainda não há link para enviar.'}
                      </p>
                      {loadingParticipants && <div className="spinner" aria-label="Carregando pessoas" />}
                      {!loadingParticipants && people.length === 0 && (
                        <p className="hint">Ninguém cadastrado neste evento ainda.</p>
                      )}
                      <ul className="list">
                        {people.map((p) => {
                          const link = revealUrl(p.participant_token)
                          return (
                            <li className="list-item" key={p.participant_id} style={{ flexWrap: 'wrap' }}>
                              <div className="person">
                                <span className="avatar" aria-hidden>{p.participant_name.trim().charAt(0).toUpperCase()}</span>
                                <div>
                                  <div className="name">{p.participant_name}</div>
                                  <div className="meta">
                                    📱 {formatWhatsApp(p.participant_whatsapp)}
                                    {ev.drawn_at && (
                                      <>
                                        {' · '}
                                        {p.revealed_at
                                          ? <span className="badge badge-seen">✓ já viu quem tirou</span>
                                          : <span className="badge badge-wait">ainda não viu</span>}
                                      </>
                                    )}
                                  </div>
                                  {ev.drawn_at && (
                                    <div className="link-box">
                                      <code>{link}</code>
                                      <span className="link-box-label">🔗 Link secreto</span>
                                      <button
                                        className="btn btn-ghost btn-sm" type="button"
                                        onClick={async () => { if (await copyText(link)) showToast(`Link de ${p.participant_name} copiado!`) }}
                                      >
                                        📋 Copiar
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="person-links">
                                {ev.drawn_at && p.participant_whatsapp && (
                                  <a
                                    className="btn btn-green btn-sm" target="_blank" rel="noreferrer"
                                    href={waLink(normalizeWhatsApp(p.participant_whatsapp), waInviteMessage(ev.event_name, p.participant_name, link))}
                                  >
                                    💬 Enviar no WhatsApp
                                  </a>
                                )}
                                {ev.drawn_at && !p.participant_whatsapp && (
                                  <span className="pill">Sem WhatsApp — copie o link</span>
                                )}
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  </li>
                )}
              </Fragment>
            )
          })}
        </ul>
        <div className="actions">
          <button className="btn btn-ghost" type="button" onClick={() => void refresh(masterCode)}>↻ Atualizar lista</button>
          <a className="btn btn-ghost" href="#/">← Voltar para o início</a>
        </div>
      </section>

      {confirmDelete && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Confirmar exclusão do evento">
          <div className="modal">
            <h3>Apagar o evento “{confirmDelete.event_name}”?</h3>
            <p>
              Isso apaga o evento, os {confirmDelete.participant_count}{' '}
              {(confirmDelete.participant_count === 1 ? 'participante' : 'participantes')} e o sorteio dele.
              <strong> Não dá para desfazer.</strong> Os links de revelação desse evento param de funcionar.
            </p>
            <div className="actions">
              <button className="btn btn-danger" type="button" disabled={busy} onClick={() => void handleDelete()}>
                {busy ? 'Apagando...' : 'Sim, apagar evento'}
              </button>
              <button className="btn btn-ghost" type="button" onClick={() => setConfirmDelete(null)}>Cancelar</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

/* -------------------------------------------------------------- revelação */
const CONFETTI = ['🎄', '🎁', '✨', '❄️', '⭐', '🔔', '🎅', '🌟']

function RevealPage({ token }: { token: string }) {
  const [copied, setCopied] = useState(false)
  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'invalid' }
    | { kind: 'not-drawn'; row: RevealRow }
    | { kind: 'revealed'; row: RevealRow }
    | { kind: 'error'; message: string }
  >({ kind: 'loading' })

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const { data, error } = await supabase.rpc('reveal_assignment', { p_token: token })
        if (cancelled) return
        if (error) {
          setState({ kind: 'error', message: supabaseErrorMessage(error) })
          return
        }
        const rows = (data ?? []) as RevealRow[]
        if (rows.length === 0) {
          setState({ kind: 'invalid' })
          return
        }
        const row = rows[0]
        setState(row.is_drawn && row.receiver_name ? { kind: 'revealed', row } : { kind: 'not-drawn', row })
      } catch (err: unknown) {
        if (!cancelled) setState({ kind: 'error', message: supabaseErrorMessage(err) })
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [token])

  if (state.kind === 'loading') {
    return (
      <section className="card center">
        <div className="spinner" aria-label="Revelando" />
        <p className="hint">Abrindo o seu presente... 🎁</p>
      </section>
    )
  }

  if (state.kind === 'invalid') {
    return (
      <section className="card center">
        <div className="empty"><div className="big" aria-hidden>🔍</div>
          <h2>Link inválido</h2>
          <p>Este link de revelação não existe ou foi digitado errado.<br />Peça ao organizador para enviar o link novamente.</p>
          <a className="btn btn-primary" href="#/">Ir para o início</a>
        </div>
      </section>
    )
  }

  if (state.kind === 'error') {
    return (
      <section className="card center">
        <div className="empty"><div className="big" aria-hidden>😕</div>
          <h2>Não foi possível revelar</h2>
          <p>{state.message}</p>
          <a className="btn btn-primary" href="#/">Ir para o início</a>
        </div>
      </section>
    )
  }

  if (state.kind === 'not-drawn') {
    const row = state.row
    return (
      <section className="card center">
        <div className="empty"><div className="big" aria-hidden>⏳</div>
          <h2>O sorteio ainda não aconteceu</h2>
          <p>
            Oi, {row.giver_name}! Você está no Amigo Oculto <strong>{row.event_name}</strong>,
            mas o organizador ainda não sorteou. Guarde este link e volte depois do sorteio. 🎄
          </p>
          <p className="hint">{formatDate(row.event_date)} · sugestão de presente: {formatBRL(Number(row.gift_value))}</p>
        </div>
      </section>
    )
  }

  const row = state.row
  return (
    <>
      <div className="confetti" aria-hidden>
        {Array.from({ length: 24 }, (_, i) => (
          <span
            key={i}
            style={{
              left: `${(i * 41) % 100}%`,
              animationDelay: `${(i % 8) * 0.7}s`,
              animationDuration: `${4 + (i % 5)}s`,
            }}
          >
            {CONFETTI[i % CONFETTI.length]}
          </span>
        ))}
      </div>
      <section className="card reveal">
        <div className="gift" aria-hidden>🎁</div>
        <h1>Oi, {row.giver_name}! Você tirou...</h1>
        <div className="drawn-name">{row.receiver_name}</div>
        <p className="event-meta">
          Amigo Oculto <strong>{row.event_name}</strong>
          <br />
          {formatDate(row.event_date)} · sugestão de presente: {formatBRL(Number(row.gift_value))}
        </p>
        <p className="hint" style={{ maxWidth: 480, margin: '18px auto 0' }}>
          🤫 Guarde segredo! Não conte para ninguém quem você tirou — a graça está no mistério.
          Boas compras e feliz Natal! 🎄
        </p>
        <div className="actions" style={{ justifyContent: 'center' }}>
          <button
            className="btn btn-gold" type="button"
            onClick={async () => {
              if (await copyText(row.receiver_name ?? '')) {
                setCopied(true)
                window.setTimeout(() => setCopied(false), 2500)
              }
            }}
          >
            {copied ? '✓ Nome copiado!' : '📋 Copiar o nome'}
          </button>
          <a className="btn btn-ghost" href="#/">Voltar para o início</a>
        </div>
      </section>
    </>
  )
}
