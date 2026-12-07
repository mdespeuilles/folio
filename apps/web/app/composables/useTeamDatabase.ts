import { type CellValue, type Field, LIMITS, type LookupSource, newView, normalizeValue, type Row, type RowLink, type View } from '@folio/db/model'

export interface FileInfo { id: string, filename: string, mime: string, size: number }
export interface DatabaseItem { id: string, pageId: string, title: string, icon: string, color: string, fields: Field[], views: View[], readOnly: boolean, rows: Row[], files: FileInfo[], linkedRows: RowLink[], lookupSources: Record<string, LookupSource> }
export type DatabaseSummaryItem = Pick<DatabaseItem, 'id' | 'pageId' | 'title' | 'icon' | 'color'>

interface Store {
  data: ShallowRef<DatabaseItem | null>
  error: Ref<'missing' | 'network' | null>
  pending: Ref<number>
  users: number
  queue: (() => Promise<unknown>)[]
  running: boolean
  stale: boolean
  /** Rows added in this tab stay visible even when the filter hides them. */
  added: Set<string>
  notify: () => void
  close: () => void
}

// Client only: a store outlives its views while it still has changes to send.
const stores = new Map<string, Store>()
let guarded = false
function guardUnload() {
  if (guarded) return
  guarded = true
  window.addEventListener('beforeunload', (event) => { if ([...stores.values()].some(store => store.pending.value > 0)) event.preventDefault() })
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/**
 * One database, shared by every view of this tab. Changes show at once and are sent one by one, in order.
 * Without network they wait and are sent again; every request can be sent twice without harm.
 */
export function useTeamDatabase(id: string, team: string) {
  const { show } = useApiError()
  const config = useRuntimeConfig()
  const key = `${team}/${id}`
  const base = `/api/t/${team}/databases/${id}`

  const open = (): Store => {
    guardUnload()
    const data = shallowRef<DatabaseItem | null>(null)
    const store: Store = { data, error: ref(null), pending: ref(0), users: 0, queue: [], running: false, stale: false, added: new Set(), notify: () => {}, close: () => {} }
    const channels = new Map<string, ReturnType<typeof openPageDocument>>()
    let messages = new Set<string>()
    let reading = 0

    const listen = (database: DatabaseItem) => {
      const sources = Object.values(database.lookupSources)
      const pages = new Set([database.pageId, ...sources.map(source => source.pageId)])
      messages = new Set([id, ...sources.map(source => source.databaseId)].map(databaseId => `database-changed:${databaseId}`))
      for (const [pageId, channel] of channels) {
        if (pages.has(pageId)) continue
        channel.messageListeners.delete(onMessage)
        channel.release()
        channels.delete(pageId)
      }
      for (const pageId of pages) {
        if (channels.has(pageId)) continue
        const channel = openPageDocument(team, pageId, config.public.collabUrl)
        channel.messageListeners.add(onMessage)
        channels.set(pageId, channel)
      }
    }
    const load = async () => {
      // An answer read before our changes were sent would undo them on screen.
      if (store.pending.value > 0) { store.stale = true; return }
      const request = ++reading
      try {
        const next = await $fetch<DatabaseItem>(base)
        if (request !== reading) return
        if (store.pending.value > 0) { store.stale = true; return }
        data.value = next
        store.error.value = null
        listen(next)
      }
      catch (e) {
        if (request !== reading) return
        const code = (e as { statusCode?: number }).statusCode
        if (code === 404) { store.error.value = 'missing'; data.value = null }
        else if (!data.value) store.error.value = 'network'
      }
    }
    const onMessage = (payload: string) => { if (messages.has(payload)) load() }
    const onFocus = () => { load() }
    window.addEventListener('focus', onFocus)
    store.notify = () => {
      const channel = channels.get(data.value?.pageId ?? '')
      if (!channel) return
      const payload = `database-changed:${id}`
      channel.provider.sendStateless(payload)
      // The server forwards to other clients. Views in this tab share the same client.
      channel.messageListeners.forEach((listener) => { if (listener !== onMessage) listener(payload) })
    }
    store.close = () => {
      window.removeEventListener('focus', onFocus)
      reading++
      for (const channel of channels.values()) {
        channel.messageListeners.delete(onMessage)
        channel.release()
      }
      channels.clear()
      stores.delete(key)
    }
    load()
    return Object.assign(store, { load })
  }

  const store = (stores.get(key) ?? open()) as Store & { load: () => Promise<void> }
  stores.set(key, store)
  store.users++

  const closeIfIdle = () => { if (store.users <= 0 && !store.pending.value && stores.get(key) === store) store.close() }

  async function drain() {
    if (store.running) return
    store.running = true
    let delay = 1000
    while (store.queue.length) {
      try {
        await store.queue[0]!()
        store.queue.shift()
        store.pending.value = store.queue.length
        delay = 1000
      }
      catch (e) {
        const code = (e as { statusCode?: number }).statusCode ?? 0
        if (code === 401) show(e)
        if (code >= 400 && code < 500 && ![401, 408, 429].includes(code)) {
          // Refused: the screen goes back to what the server has.
          store.queue.shift()
          store.pending.value = store.queue.length
          store.stale = true
          show(e)
        }
        else {
          await new Promise(resolve => setTimeout(resolve, delay))
          delay = Math.min(delay * 2, 15_000)
        }
      }
    }
    store.running = false
    store.notify()
    if (store.stale) { store.stale = false; await store.load() }
    closeIfIdle()
  }
  function send(request: () => Promise<unknown>) {
    store.queue.push(request)
    store.pending.value = store.queue.length
    drain()
  }
  /** Local change, shown at once. */
  function change(edit: (draft: DatabaseItem) => void) {
    if (!store.data.value) return
    const draft = { ...store.data.value, fields: clone(store.data.value.fields), views: clone(store.data.value.views), rows: [...store.data.value.rows], files: [...store.data.value.files] }
    edit(draft)
    store.data.value = draft
  }
  const put = (path: string, body: unknown, method: 'PUT' | 'POST' | 'PATCH' | 'DELETE' = 'PUT') => {
    const copy = body === undefined ? undefined : clone(body) as Record<string, unknown>
    send(() => $fetch(base + path, { method, body: copy }))
  }

  return {
    data: store.data,
    error: store.error,
    pending: store.pending,
    isAdded: (rowId: string) => store.added.has(rowId),
    forgetAdded: () => store.added.clear(),
    reload: store.load,
    release: () => { store.users--; closeIfIdle() },

    rename: (patch: { title?: string, icon?: string, color?: string }) => {
      change((draft) => { Object.assign(draft, patch) })
      put('', patch, 'PATCH')
    },
    remove: () => { put('', undefined, 'DELETE') },

    setValue: (rowId: string, fieldId: string, value: CellValue | null, related: { files?: FileInfo[], rows?: RowLink[] } = {}) => {
      const field = store.data.value?.fields.find(item => item.id === fieldId)
      const row = store.data.value?.rows.find(item => item.id === rowId)
      if (!field || !row) return
      const next = normalizeValue(field, value)
      if (next === undefined || JSON.stringify(next ?? null) === JSON.stringify(row.values[fieldId] ?? null)) return
      change((draft) => {
        if (related.files?.length) draft.files.push(...related.files.filter(file => !draft.files.some(known => known.id === file.id)))
        if (related.rows?.length) {
          const known = new Map(draft.linkedRows.map(row => [row.id, row]))
          for (const row of related.rows) known.set(row.id, row)
          draft.linkedRows = [...known.values()]
        }
        draft.rows = draft.rows.map((item) => {
          if (item.id !== rowId) return item
          const { [fieldId]: _old, ...rest } = item.values
          return { ...item, values: next === null ? rest : { ...rest, [fieldId]: next } }
        })
      })
      if (store.data.value?.fields.some(item => item.lookup?.relationFieldId === fieldId)) store.stale = true
      put(`/rows/${rowId}`, { values: { [fieldId]: next } }, 'PATCH')
    },
    /** `afterId`: undefined is the end, null the beginning. */
    addRow: (values: Record<string, CellValue> = {}, afterId?: string | null, rowId: string = crypto.randomUUID()) => {
      if ((store.data.value?.rows.length ?? 0) >= LIMITS.rows) { show({ statusCode: 409, data: { data: { code: 'too_many_rows' } } }); return null }
      store.added.add(rowId)
      change((draft) => {
        const at = afterId === undefined ? draft.rows.length : afterId === null ? 0 : draft.rows.findIndex(row => row.id === afterId) + 1
        draft.rows.splice(at, 0, { id: rowId, position: 0, values: clone(values) })
      })
      if (Object.keys(values).some(id => store.data.value?.fields.some(field => field.id === id && field.type === 'rowRelation'))) store.stale = true
      put('/rows', { id: rowId, values, ...(afterId === undefined ? {} : { afterId }) }, 'POST')
      return rowId
    },
    removeRow: (rowId: string) => {
      change((draft) => { draft.rows = draft.rows.filter(row => row.id !== rowId) })
      put(`/rows/${rowId}`, undefined, 'DELETE')
    },
    moveRow: (rowId: string, afterId: string | null) => {
      change((draft) => {
        const row = draft.rows.find(item => item.id === rowId)
        if (!row) return
        draft.rows = draft.rows.filter(item => item !== row)
        draft.rows.splice(afterId ? draft.rows.findIndex(item => item.id === afterId) + 1 : 0, 0, row)
      })
      put(`/rows/${rowId}/move`, { afterId }, 'POST')
    },

    putField: (field: Field, index?: number, removedOptions?: string[]) => {
      const previous = store.data.value?.fields.find(item => item.id === field.id)
      change((draft) => {
        const at = draft.fields.findIndex(item => item.id === field.id)
        draft.fields = draft.fields.filter(item => item.id !== field.id)
        draft.fields.splice(at === 0 ? 0 : Math.max(1, index ?? (at < 0 ? draft.fields.length : at)), 0, clone(field))
        // Values of another type are not shown until the server has converted them.
        if (previous && previous.type !== field.type) draft.rows = draft.rows.map(({ values: { [field.id]: _old, ...values }, ...row }) => ({ ...row, values }))
      })
      if ((previous && previous.type !== field.type) || field.type === 'lookup' || removedOptions?.length) store.stale = true
      put(`/fields/${field.id}`, { field, index, removedOptions })
    },
    removeField: (fieldId: string) => {
      if (store.data.value?.fields.some(field => field.lookup?.relationFieldId === fieldId || (field.id === fieldId && field.lookup))) store.stale = true
      change((draft) => {
        draft.fields = draft.fields.filter(field => field.id !== fieldId)
        for (const view of draft.views) {
          view.sorts = view.sorts.filter(sort => sort.fieldId !== fieldId)
          view.filter.conditions = view.filter.conditions.filter(condition => condition.fieldId !== fieldId)
        }
      })
      put(`/fields/${fieldId}`, undefined, 'DELETE')
    },
    putView: (view: View, index?: number) => {
      change((draft) => {
        const at = draft.views.findIndex(item => item.id === view.id)
        draft.views = draft.views.filter(item => item.id !== view.id)
        draft.views.splice(index ?? (at < 0 ? draft.views.length : at), 0, clone(view))
      })
      put(`/views/${view.id}`, { view, index })
    },
    removeView: (viewId: string) => {
      change((draft) => { draft.views = draft.views.filter(view => view.id !== viewId) })
      put(`/views/${viewId}`, undefined, 'DELETE')
    },
  }
}
export type DatabaseHandle = ReturnType<typeof useTeamDatabase>

export function useDatabaseRowLinks(target: () => string | undefined) {
  const { slug } = usePages()
  const rows = shallowRef<RowLink[]>([])
  const status = ref<'idle' | 'pending' | 'success' | 'error'>('idle')
  watch([slug, target], async ([team, id], _before, onCleanup) => {
    rows.value = []
    status.value = 'idle'
    if (!id) return
    const request = new AbortController()
    onCleanup(() => request.abort())
    status.value = 'pending'
    try {
      const found = await $fetch<RowLink[]>(`/api/t/${team}/databases/${id}/row-links`, { signal: request.signal })
      if (!request.signal.aborted) {
        rows.value = found
        status.value = 'success'
      }
    }
    catch {
      if (!request.signal.aborted) status.value = 'error'
    }
  }, { immediate: true })
  return { rows, status }
}

/** Databases of the team: to link an existing one, and to create one. */
export function useDatabases() {
  const { t } = useI18n()
  const { slug } = usePages()
  const list = () => $fetch<DatabaseSummaryItem[]>(`/api/t/${slug.value}/databases`)
  const create = async (pageId: string, id: string = crypto.randomUUID()) => {
    const option = (name: 'todo' | 'doing' | 'done', color: 'purple' | 'blue' | 'green') => ({ id: crypto.randomUUID(), name: t(`database.template.${name}`), color })
    const fields: Field[] = [
      { id: crypto.randomUUID(), name: t('database.template.name'), type: 'text' },
      { id: crypto.randomUUID(), name: t('database.template.status'), type: 'select', options: [option('todo', 'purple'), option('doing', 'blue'), option('done', 'green')] },
      { id: crypto.randomUUID(), name: t('database.template.due'), type: 'date' },
    ]
    const views = [newView(crypto.randomUUID(), t('database.views.table'), 'table'), newView(crypto.randomUUID(), t('database.views.list'), 'list')]
    return $fetch<DatabaseItem>(`/api/t/${slug.value}/databases`, { method: 'POST', body: { id, pageId, title: '', fields, views } })
  }
  return { list, create }
}
