import { useState, useEffect, useRef } from 'react'
import { FILE_CONTEXTS } from '../components/FileList'
import { findFileByLink } from '../lib/fileLink'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../contexts/AppContext'
import { sb } from '../lib/supabase'
import Avatar from '../components/Avatar'
import MultiSelect from '../components/MultiSelect'
import Pagination from '../components/Pagination'
import FileThumb from '../components/FileThumb'

function AvatarStack({ assignees = [], size = 24 }) {
  if (assignees.length === 0) return <span style={{ color: 'var(--slate-300)', fontSize: 12 }}>—</span>
  const show = assignees.slice(0, 3)
  const extra = assignees.length - show.length
  return (
    <div style={{ display: 'flex', alignItems: 'center' }}>
      {show.map((a, i) => (
        <div key={a.id} style={{ marginLeft: i === 0 ? 0 : -8, zIndex: show.length - i }}>
          <Avatar assignee={a} size={size} />
        </div>
      ))}
      {extra > 0 && (
        <div style={{
          width: size, height: size, borderRadius: '50%', marginLeft: -8,
          background: 'var(--slate-200)', color: 'var(--slate-600)',
          fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center',
          border: '2px solid #fff', zIndex: 0,
        }}>+{extra}</div>
      )}
    </div>
  )
}

const fmt = d => {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
}

const EMPTY_FORM = { name: '', context: 'Files', description: '', link: '', assignee_ids: [], project_ids: [] }

function SortIcon({ col, sortCol, sortDir }) {
  if (sortCol !== col) return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="11" height="11" style={{ opacity: 0.3, marginLeft: 4 }}>
      <line x1="12" y1="5" x2="12" y2="19"/><polyline points="5 12 12 5 19 12"/>
    </svg>
  )
  return sortDir === 'asc'
    ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" width="11" height="11" style={{ marginLeft: 4, color: 'var(--blue-500)' }}><polyline points="5 12 12 5 19 12"/></svg>
    : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" width="11" height="11" style={{ marginLeft: 4, color: 'var(--blue-500)' }}><polyline points="19 12 12 19 5 12"/></svg>
}

const VIEWS = [['list', '☰ List'], ['small', '▦ Small icons'], ['large', '⊞ Large icons']]
const VIEW_KEY = 'worky-files-view'

export default function Files() {
  const { user, data, showToast, defaultProjectFor } = useApp()
  const navigate = useNavigate()

  const [files, setFiles]       = useState([])
  const [loading, setLoading]   = useState(true)
  const [search, setSearch]     = useState('')
  const [showArchived, setShowArchived] = useState(false)

  // ── Toolbar filters ────────────────────────────────────────
  const [filterAssigneeIds, setFilterAssigneeIds] = useState([])
  const [filterProjectIds, setFilterProjectIds]   = useState([])
  const [contextTab, setContextTab]   = useState('Files')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo]     = useState('')

  // ── Sort ───────────────────────────────────────────────────
  const [sortCol, setSortCol] = useState('date')
  const [sortDir, setSortDir] = useState('desc')

  // ── View mode (remembered in this browser) ─────────────────
  const [view, setView] = useState(() => {
    const saved = localStorage.getItem(VIEW_KEY)
    return VIEWS.some(([v]) => v === saved) ? saved : 'list'
  })
  const changeView = v => { setView(v); localStorage.setItem(VIEW_KEY, v); setMenuOpenId(null) }

  // ── Pagination ─────────────────────────────────────────────
  const [page, setPage]         = useState(1)
  const [pageSize, setPageSize] = useState(10)

  // ── 3-dot menu ─────────────────────────────────────────────
  const [menuOpenId, setMenuOpenId] = useState(null)
  const menuRef = useRef(null)

  const [showModal, setShowModal] = useState(false)
  const [form, setForm]           = useState(EMPTY_FORM)
  const [saving, setSaving]       = useState(false)

  // ── Edit / Delete ──────────────────────────────────────────
  const [editingFile, setEditingFile]     = useState(null) // file object being edited
  const [editForm, setEditForm]           = useState(EMPTY_FORM)
  const [editSaving, setEditSaving]       = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)

  // ── Bulk select ────────────────────────────────────────────
  const [selected, setSelected]   = useState(new Set())
  const [bulkField, setBulkField] = useState(null) // 'assignees' | 'projects'
  const [bulkMode, setBulkMode]   = useState('add') // 'add' | 'replace' | 'remove'
  const [bulkIds, setBulkIds]     = useState([])
  const [bulkTarget, setBulkTarget] = useState(null) // file ids this dialog applies to; null = current selection
  const [bulkContext, setBulkContext] = useState('Files')
  const [bulkSaving, setBulkSaving] = useState(false)

  useEffect(() => {
    if (!user) return
    fetchFiles()
  }, [user])

  useEffect(() => {
    const h = e => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpenId(null) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  const fetchFiles = async () => {
    setLoading(true)
    const { data: rows, error } = await sb
      .from('files')
      .select(`
        *,
        assignee_files(assignee_id, assignees(id, name, color, initials, photo_url)),
        project_files(project_id, projects(id, name, emoji))
      `)
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })

    if (error) {
      console.error('Files fetch error:', error)
      setFiles([])
    } else {
      setFiles((rows || []).map(f => ({
        id: f.id,
        name: f.name,
        description: f.description || '',
        link: f.link || '',
        createdAt: f.created_at || '',
        archived: f.archived || false,
        source: f.source || '',
        context: f.context || 'Files',
        assignees: (f.assignee_files || [])
          .map(af => af.assignees)
          .filter(Boolean)
          .map(a => ({ ...a, photoUrl: a.photo_url })),
        projects: (f.project_files || [])
          .map(pf => pf.projects)
          .filter(Boolean),
      })))
    }
    setLoading(false)
  }

  // ── Filtering ──────────────────────────────────────────────
  const baseFiltered = files.filter(f => {
    if (!showArchived && f.archived) return false

    const q = search.toLowerCase()
    if (q && !f.name.toLowerCase().includes(q) && !f.description.toLowerCase().includes(q)) return false

    if (filterAssigneeIds.length > 0 && !f.assignees.some(a => filterAssigneeIds.includes(a.id))) return false
    if (filterProjectIds.length > 0  && !f.projects.some(p  => filterProjectIds.includes(p.id)))  return false

    if (dateFrom && f.createdAt && f.createdAt < dateFrom) return false
    if (dateTo   && f.createdAt && f.createdAt.slice(0, 10) > dateTo) return false

    return true
  })
  const filtered = baseFiltered.filter(f => f.context === contextTab)
  const contextCount = c => baseFiltered.filter(f => f.context === c).length

  // ── Sorting ────────────────────────────────────────────────
  const sorted = [...filtered].sort((a, b) => {
    let va, vb
    if (sortCol === 'name') {
      va = a.name.toLowerCase(); vb = b.name.toLowerCase()
    } else if (sortCol === 'date') {
      va = a.createdAt; vb = b.createdAt
    } else if (sortCol === 'assignee') {
      va = (a.assignees[0]?.name || '').toLowerCase(); vb = (b.assignees[0]?.name || '').toLowerCase()
    } else if (sortCol === 'project') {
      va = (a.projects[0]?.name || '').toLowerCase(); vb = (b.projects[0]?.name || '').toLowerCase()
    }
    if (va < vb) return sortDir === 'asc' ? -1 : 1
    if (va > vb) return sortDir === 'asc' ? 1 : -1
    return 0
  })

  const handleSort = col => {
    if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortCol(col); setSortDir('asc') }
    setPage(1)
  }

  const paginated = sorted.slice((page - 1) * pageSize, page * pageSize)

  const hasFilters = filterAssigneeIds.length > 0 || filterProjectIds.length > 0 || dateFrom || dateTo

  // ── Bulk select ────────────────────────────────────────────
  const toggleSelect = id => setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const allSelected  = sorted.length > 0 && sorted.every(f => selected.has(f.id))
  const toggleAll    = () => setSelected(allSelected ? new Set() : new Set(sorted.map(f => f.id)))

  const renderMenu = file => (
    <>
      <button
        onClick={() => setMenuOpenId(id => id === file.id ? null : file.id)}
        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px 6px', color: 'var(--slate-400)', borderRadius: 4 }}
      >
        <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
          <circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>
        </svg>
      </button>
      {menuOpenId === file.id && (
        <div ref={el => {
          menuRef.current = el
          // Flip the menu if it would spill past the left edge of the list
          const edge = el?.closest('.card')?.getBoundingClientRect().left
          if (el && el.getBoundingClientRect().left < edge) { el.style.right = 'auto'; el.style.left = '0' }
        }} style={{
          position: 'absolute', right: 0, top: '100%', zIndex: 200,
          background: 'var(--white)', border: '1px solid var(--slate-200)',
          borderRadius: 8, boxShadow: 'var(--shadow-lg)', minWidth: 170, padding: '4px 0',
        }}>
          {[
            {
              label: 'Edit', color: 'var(--slate-700)',
              icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>,
              onClick: () => openEdit(file),
            },
            { label: 'Change Project',  color: 'var(--slate-700)', icon: <span style={{ width: 14, textAlign: 'center' }}>📁</span>, onClick: () => openForFile(file, 'projects') },
            { label: 'Change Assignee', color: 'var(--slate-700)', icon: <span style={{ width: 14, textAlign: 'center' }}>👤</span>, onClick: () => openForFile(file, 'assignees') },
            { label: 'Change Context',  color: 'var(--slate-700)', icon: <span style={{ width: 14, textAlign: 'center' }}>🏷️</span>, onClick: () => openForFile(file, 'context') },
            {
              label: file.archived ? 'Unarchive' : 'Archive', color: 'var(--slate-700)',
              icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14"><polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/></svg>,
              onClick: () => handleToggleArchive(file),
            },
            {
              label: 'Delete', color: 'var(--red-500)',
              icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>,
              onClick: () => { setMenuOpenId(null); setConfirmDeleteId(file.id) },
            },
          ].map(item => (
            <button key={item.label} onClick={item.onClick}
              style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '8px 14px', background: 'none', border: 'none', cursor: 'pointer', fontSize: 13, color: item.color, textAlign: 'left' }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--slate-50)'}
              onMouseLeave={e => e.currentTarget.style.background = 'none'}
            >
              {item.icon}{item.label}
            </button>
          ))}
        </div>
      )}
    </>
  )

  const targetIds = bulkTarget || [...selected]

  const openBulk = field => { setBulkTarget(null); setBulkField(field); setBulkMode('add'); setBulkIds([]); setBulkContext('Files') }

  // From a row's 3-dot menu: act on that one file, pre-filled with its current values
  const openForFile = (file, field) => {
    setMenuOpenId(null)
    setBulkTarget([file.id])
    setBulkField(field)
    setBulkMode('replace')
    setBulkIds(field === 'assignees' ? file.assignees.map(a => a.id) : field === 'projects' ? file.projects.map(p => p.id) : [])
    setBulkContext(file.context || 'Files')
  }

  const closeBulk = () => { setBulkField(null); setBulkTarget(null) }

  const handleBulkContextSave = async () => {
    const ids = targetIds
    setBulkSaving(true)
    const { error } = await sb.from('files').update({ context: bulkContext }).in('id', ids).eq('user_id', user.id)
    setBulkSaving(false)
    if (error) { showToast(error.message, 'error'); return }
    setFiles(fs => fs.map(f => ids.includes(f.id) ? { ...f, context: bulkContext } : f))
    showToast(`Context set to ${bulkContext} on ${ids.length} file${ids.length === 1 ? '' : 's'}`)
    closeBulk()
    setSelected(new Set())
  }

  const handleBulkSave = async () => {
    const isAssignees = bulkField === 'assignees'
    const table  = isAssignees ? 'assignee_files' : 'project_files'
    const fkCol  = isAssignees ? 'assignee_id' : 'project_id'
    const key    = isAssignees ? 'assignees' : 'projects'
    const lookup = isAssignees ? data.assignees : data.projects
    const fileIds = targetIds
    setBulkSaving(true)

    // Work out the final set of ids for each file, then rewrite only files that change
    const changes = fileIds.map(fid => {
      const file = files.find(f => f.id === fid)
      const current = (file?.[key] || []).map(x => x.id)
      let next
      if (bulkMode === 'replace')     next = [...bulkIds]
      else if (bulkMode === 'remove') next = current.filter(id => !bulkIds.includes(id))
      else                            next = [...current, ...bulkIds.filter(id => !current.includes(id))]
      const same = next.length === current.length && next.every(id => current.includes(id))
      return { fid, next, same }
    }).filter(c => !c.same)

    if (changes.length > 0) {
      const changedIds = changes.map(c => c.fid)
      const { error: delErr } = await sb.from(table).delete().in('file_id', changedIds).eq('user_id', user.id)
      if (delErr) { showToast(delErr.message, 'error'); setBulkSaving(false); return }
      const rows = changes.flatMap(c => c.next.map(id => ({ [fkCol]: id, file_id: c.fid, user_id: user.id })))
      if (rows.length > 0) {
        const { error: insErr } = await sb.from(table).insert(rows)
        if (insErr) { showToast(insErr.message, 'error'); setBulkSaving(false); fetchFiles(); return }
      }
      const nextById = Object.fromEntries(changes.map(c => [c.fid, c.next]))
      setFiles(fs => fs.map(f => nextById[f.id]
        ? { ...f, [key]: nextById[f.id].map(id => lookup.find(x => x.id === id)).filter(Boolean) }
        : f
      ))
    }

    showToast(`${isAssignees ? 'Assignees' : 'Projects'} updated on ${changes.length} file${changes.length === 1 ? '' : 's'}`)
    setBulkSaving(false)
    closeBulk()
    setSelected(new Set())
  }

  // ── Archive toggle ─────────────────────────────────────────
  const handleToggleArchive = async (file) => {
    setMenuOpenId(null)
    const newVal = !file.archived
    const { error } = await sb.from('files').update({ archived: newVal }).eq('id', file.id).eq('user_id', user.id)
    if (error) { showToast(error.message, 'error'); return }
    setFiles(fs => fs.map(f => f.id === file.id ? { ...f, archived: newVal } : f))
    showToast(newVal ? 'File archived' : 'File unarchived')
  }

  // ── Edit ──────────────────────────────────────────────────
  const openEdit = (file) => {
    setMenuOpenId(null)
    setEditForm({
      name: file.name,
      context: file.context || 'Files',
      description: file.description,
      link: file.link,
      assignee_ids: file.assignees.map(a => a.id),
      project_ids: file.projects.map(p => p.id),
    })
    setEditingFile(file)
  }

  const handleSaveEdit = async (e) => {
    e.preventDefault()
    if (!editForm.name.trim()) return
    setEditSaving(true)

    const { error } = await sb.from('files')
      .update({ name: editForm.name.trim(), context: editForm.context, description: editForm.description.trim(), link: editForm.link.trim(), source: 'Front End' })
      .eq('id', editingFile.id).eq('user_id', user.id)

    if (error) { showToast(error.message, 'error'); setEditSaving(false); return }

    // Replace assignee_files
    await sb.from('assignee_files').delete().eq('file_id', editingFile.id).eq('user_id', user.id)
    if (editForm.assignee_ids.length > 0) {
      await sb.from('assignee_files').insert(
        editForm.assignee_ids.map(aid => ({ assignee_id: aid, file_id: editingFile.id, user_id: user.id }))
      )
    }

    // Replace project_files
    await sb.from('project_files').delete().eq('file_id', editingFile.id).eq('user_id', user.id)
    if (editForm.project_ids.length > 0) {
      await sb.from('project_files').insert(
        editForm.project_ids.map(pid => ({ project_id: pid, file_id: editingFile.id, user_id: user.id }))
      )
    }

    const assignees = editForm.assignee_ids.map(id => data.assignees.find(a => a.id === id)).filter(Boolean)
    const projects  = editForm.project_ids.map(id => data.projects.find(p => p.id === id)).filter(Boolean)

    setFiles(fs => fs.map(f => f.id === editingFile.id
      ? { ...f, context: editForm.context, name: editForm.name.trim(), description: editForm.description.trim(), link: editForm.link.trim(), source: 'Front End', assignees, projects }
      : f
    ))
    showToast('File updated')
    setEditingFile(null)
    setEditSaving(false)
  }

  // ── Delete ─────────────────────────────────────────────────
  const handleDelete = async () => {
    const id = confirmDeleteId
    setConfirmDeleteId(null)
    await sb.from('assignee_files').delete().eq('file_id', id).eq('user_id', user.id)
    await sb.from('project_files').delete().eq('file_id', id).eq('user_id', user.id)
    const { error } = await sb.from('files').delete().eq('id', id).eq('user_id', user.id)
    if (error) { showToast(error.message, 'error'); return }
    setFiles(fs => fs.filter(f => f.id !== id))
    showToast('File deleted')
  }

  // ── New file ───────────────────────────────────────────────
  const handleCreate = async (e) => {
    e.preventDefault()
    if (!form.name.trim()) return
    setSaving(true)

    let { data: file, error } = await sb
      .from('files')
      .insert({ name: form.name.trim(), context: form.context, description: form.description.trim(), link: form.link.trim(), user_id: user.id, source: 'Front End' })
      .select()
      .single()

    // Link already exists (unique on files.link_key): reuse that file and add the chosen assignees/projects to it
    let reused = false
    let newAssigneeIds = form.assignee_ids
    let newProjectIds  = form.project_ids
    // No project chosen → use the assignees' default project
    if (newProjectIds.length === 0) {
      const dp = defaultProjectFor(form.assignee_ids)
      if (dp) newProjectIds = [dp]
    }
    if (error?.code === '23505') {
      const existing = await findFileByLink(form.link.trim())
      if (existing) { file = existing; error = null; reused = true }
    }
    if (error) { showToast(error.message, 'error'); setSaving(false); return }

    if (reused) {
      // Skip links that already exist so the inserts below can't fail on the primary key
      const [{ data: af }, { data: pf }] = await Promise.all([
        sb.from('assignee_files').select('assignee_id').eq('file_id', file.id),
        sb.from('project_files').select('project_id').eq('file_id', file.id),
      ])
      newAssigneeIds = form.assignee_ids.filter(id => !(af || []).some(r => r.assignee_id === id))
      newProjectIds  = form.project_ids.filter(id => !(pf || []).some(r => r.project_id === id))
    }

    if (newAssigneeIds.length > 0) {
      await sb.from('assignee_files').insert(
        newAssigneeIds.map(aid => ({ assignee_id: aid, file_id: file.id, user_id: user.id }))
      )
    }
    if (newProjectIds.length > 0) {
      await sb.from('project_files').insert(
        newProjectIds.map(pid => ({ project_id: pid, file_id: file.id, user_id: user.id }))
      )
    }

    const assignees = form.assignee_ids.map(id => data.assignees.find(a => a.id === id)).filter(Boolean)
    const projects  = newProjectIds.map(id => data.projects.find(p => p.id === id)).filter(Boolean)

    if (reused) {
      await fetchFiles()
      showToast('File already existed — linked the existing one')
      setForm(EMPTY_FORM); setShowModal(false); setSaving(false)
      return
    }

    setFiles(fs => [{
      id: file.id, name: file.name, description: file.description || '',
      link: file.link || '', createdAt: file.created_at || '',
      archived: false, source: 'Front End', context: file.context || form.context, assignees, projects,
    }, ...fs])

    showToast('File created')
    setForm(EMPTY_FORM)
    setShowModal(false)
    setSaving(false)
  }

  const thStyle = col => ({
    cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap',
    color: sortCol === col ? 'var(--blue-600)' : undefined,
  })

  return (
    <div className="page active">
      <div className="page-header">
        <span className="page-title">Files</span>
        <button className="btn btn-primary" onClick={() => setShowModal(true)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" width="14" height="14"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          New File
        </button>
      </div>

      <div className="page-content">
        {/* ── Toolbar ── */}
        <div className="toolbar" style={{ marginBottom: 12, display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          <div className="search-wrap" style={{ alignSelf: 'center' }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="15" height="15"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input
              className="search-input"
              placeholder="Search files…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>

          <div style={{ width: 200 }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--slate-400)', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 4 }}>Assignees</div>
            <MultiSelect
              options={data.assignees.map(a => ({ id: a.id, label: a.name }))}
              value={filterAssigneeIds}
              onChange={setFilterAssigneeIds}
              placeholder="All assignees"
            />
          </div>

          <div style={{ width: 200 }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--slate-400)', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 4 }}>Projects</div>
            <MultiSelect
              options={data.projects.map(p => ({ id: p.id, label: p.name, prefix: p.emoji }))}
              value={filterProjectIds}
              onChange={setFilterProjectIds}
              placeholder="All projects"
            />
          </div>

          <div>
            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--slate-400)', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 4 }}>Date From</div>
            <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
              style={{ padding: '6px 8px', border: '1px solid var(--slate-200)', borderRadius: 6, fontSize: 13, color: 'var(--slate-700)', background: 'var(--white)' }} />
          </div>
          <div>
            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--slate-400)', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 4 }}>Date To</div>
            <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
              style={{ padding: '6px 8px', border: '1px solid var(--slate-200)', borderRadius: 6, fontSize: 13, color: 'var(--slate-700)', background: 'var(--white)' }} />
          </div>

          {hasFilters && (
            <button className="btn btn-secondary" style={{ fontSize: 12, padding: '5px 12px', alignSelf: 'flex-end' }}
              onClick={() => { setFilterAssigneeIds([]); setFilterProjectIds([]); setDateFrom(''); setDateTo('') }}>
              Clear Filters
            </button>
          )}

          <button
            className="btn btn-secondary"
            style={{ fontSize: 12, padding: '5px 12px', alignSelf: 'flex-end', background: showArchived ? 'var(--slate-200)' : undefined, fontWeight: showArchived ? 700 : undefined }}
            onClick={() => setShowArchived(v => !v)}
          >
            {showArchived ? 'Showing All' : 'Show All'}
          </button>
        </div>

        {/* ── Context tabs ── */}
        <div className="page-tabs" style={{ marginBottom: 12 }}>
          {FILE_CONTEXTS.map(c => (
            <button key={c} className={`page-tab${contextTab === c ? ' active' : ''}`}
              onClick={() => { setContextTab(c); setPage(1); setSelected(new Set()) }}>
              {c}
              <span className="page-tab-count">{contextCount(c)}</span>
            </button>
          ))}
        </div>

        {/* ── View switcher ── */}
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
          {view !== 'list' && sorted.length > 0 && (
            <>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--slate-500)' }}>
                <input type="checkbox" checked={allSelected} onChange={toggleAll} /> Select all
              </label>
              <select
                value={`${sortCol}:${sortDir}`}
                onChange={e => { const [c, d] = e.target.value.split(':'); setSortCol(c); setSortDir(d); setPage(1) }}
                style={{ padding: '4px 8px', fontSize: 12, border: '1px solid var(--slate-200)', borderRadius: 6, background: 'var(--white)' }}
              >
                <option value="date:desc">Newest first</option>
                <option value="date:asc">Oldest first</option>
                <option value="name:asc">Name A–Z</option>
                <option value="name:desc">Name Z–A</option>
                <option value="project:asc">Project A–Z</option>
                <option value="project:desc">Project Z–A</option>
                <option value="assignee:asc">Assignee A–Z</option>
                <option value="assignee:desc">Assignee Z–A</option>
              </select>
            </>
          )}
          <div style={{ display: 'flex', gap: 4, marginLeft: 'auto' }}>
            {VIEWS.map(([v, label]) => (
              <button key={v} className={`btn btn-sm ${view === v ? 'btn-primary' : 'btn-secondary'}`}
                aria-pressed={view === v} onClick={() => changeView(v)}>
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* ── Bulk action bar ── */}
        {selected.size > 0 && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '10px 14px', background: 'var(--blue-50)', borderRadius: 8, marginBottom: 12, fontSize: 13 }}>
            <span style={{ fontWeight: 600, marginRight: 4 }}>{selected.size} selected</span>
            <button className="btn btn-sm btn-secondary" onClick={() => openBulk('assignees')}>👤 Change Assignees</button>
            <button className="btn btn-sm btn-secondary" onClick={() => openBulk('projects')}>📁 Change Projects</button>
            <button className="btn btn-sm btn-secondary" onClick={() => openBulk('context')}>🏷️ Change Context</button>
            <button className="btn btn-sm btn-secondary" style={{ marginLeft: 'auto' }} onClick={() => setSelected(new Set())}>✕ Clear</button>
          </div>
        )}

        {/* ── Table / icons ── */}
        <div className="card" style={{ overflowX: view === 'list' ? 'auto' : 'visible' }}>
          {loading ? (
            <div style={{ textAlign: 'center', padding: '40px', color: 'var(--slate-400)', fontSize: 13 }}>Loading…</div>
          ) : sorted.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px', color: 'var(--slate-400)', fontSize: 13 }}>
              {files.length === 0 ? 'No files yet.' : 'No files match your filters.'}
            </div>
          ) : view !== 'list' ? (
            <div style={{
              display: 'grid', gap: view === 'large' ? 16 : 10, padding: 14,
              gridTemplateColumns: `repeat(auto-fill, minmax(${view === 'large' ? 220 : 130}px, 1fr))`,
            }}>
              {paginated.map(file => {
                const large = view === 'large'
                const thumb = <FileThumb key={file.link} file={file} projects={data.projects} height={large ? 140 : 72} />
                return (
                  <div key={file.id} style={{
                    minWidth: 0, padding: 8, borderRadius: 10, position: 'relative',
                    border: `1px solid ${selected.has(file.id) ? 'var(--blue-400)' : 'var(--slate-200)'}`,
                    background: selected.has(file.id) ? 'var(--blue-50)' : 'var(--white)',
                    opacity: file.archived ? 0.6 : 1,
                  }}>
                    <input type="checkbox" checked={selected.has(file.id)} onChange={() => toggleSelect(file.id)}
                      aria-label={`Select ${file.name}`}
                      style={{ position: 'absolute', top: 14, left: 14, zIndex: 1 }} />
                    {file.link
                      ? <a href={file.link} target="_blank" rel="noopener noreferrer" tabIndex={-1} style={{ display: 'block' }}>{thumb}</a>
                      : thumb}
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 4, marginTop: 8 }}>
                      <div title={file.name} style={{
                        flex: 1, minWidth: 0, fontWeight: 600, fontSize: large ? 13 : 12, overflow: 'hidden', wordBreak: 'break-word',
                        display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
                      }}>
                        {file.link
                          ? <a href={file.link} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--blue-600)', textDecoration: 'none' }}>{file.name}</a>
                          : file.name}
                      </div>
                      <div style={{ position: 'relative' }}>{renderMenu(file)}</div>
                    </div>
                    {large && (
                      <>
                        {file.description && (
                          <div title={file.description} style={{ fontSize: 12, color: 'var(--slate-500)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {file.description}
                          </div>
                        )}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, minHeight: 24 }}>
                          <span style={{ fontSize: 11, color: 'var(--slate-400)' }}>{fmt(file.createdAt)}</span>
                          {file.assignees.length > 0 && <AvatarStack assignees={file.assignees} size={22} />}
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <table className="task-table">
              <thead>
                <tr>
                  <th style={{ width: 32 }}>
                    <input type="checkbox" checked={allSelected} onChange={toggleAll} title="Select all" />
                  </th>
                  <th style={thStyle('name')} onClick={() => handleSort('name')}>
                    FILE NAME <SortIcon col="name" sortCol={sortCol} sortDir={sortDir} />
                  </th>
                  <th>DESCRIPTION</th>
                  <th style={{ ...thStyle('date'), width: 130 }} onClick={() => handleSort('date')}>
                    DATE <SortIcon col="date" sortCol={sortCol} sortDir={sortDir} />
                  </th>
                  <th style={{ ...thStyle('assignee'), width: 200 }} onClick={() => handleSort('assignee')}>
                    ASSIGNEES <SortIcon col="assignee" sortCol={sortCol} sortDir={sortDir} />
                  </th>
                  <th style={{ ...thStyle('project'), width: 220 }} onClick={() => handleSort('project')}>
                    PROJECTS <SortIcon col="project" sortCol={sortCol} sortDir={sortDir} />
                  </th>
                  <th style={{ width: 130 }}>CONTEXT</th>
                  <th style={{ width: 110 }}>SOURCE</th>
                  <th style={{ width: 40 }} />
                </tr>
              </thead>
              <tbody>
                {paginated.map(file => (
                  <tr key={file.id} className={selected.has(file.id) ? 'selected' : ''} style={{ opacity: file.archived ? 0.6 : 1 }}>
                    <td onClick={e => e.stopPropagation()}>
                      <input type="checkbox" checked={selected.has(file.id)} onChange={() => toggleSelect(file.id)} />
                    </td>

                    {/* File Name */}
                    <td style={{ fontWeight: 600, maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {file.link ? (
                        <a
                          href={file.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: file.archived ? 'var(--slate-400)' : 'var(--blue-600)', textDecoration: 'none' }}
                          onMouseEnter={e => e.currentTarget.style.textDecoration = 'underline'}
                          onMouseLeave={e => e.currentTarget.style.textDecoration = 'none'}
                        >
                          {file.name}
                        </a>
                      ) : (
                        <span style={{ color: file.archived ? 'var(--slate-400)' : undefined }}>{file.name}</span>
                      )}
                    </td>

                    {/* Description */}
                    <td style={{ fontSize: 13, color: 'var(--slate-500)', maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {file.description || <span style={{ color: 'var(--slate-300)' }}>—</span>}
                    </td>

                    {/* Date */}
                    <td style={{ fontSize: 12, color: 'var(--slate-500)', whiteSpace: 'nowrap' }}>
                      {fmt(file.createdAt)}
                    </td>

                    {/* Assignees */}
                    <td onClick={e => e.stopPropagation()}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                        {file.assignees.length === 0
                          ? <span style={{ color: 'var(--slate-300)', fontSize: 12 }}>—</span>
                          : (
                            <>
                              <div style={{ cursor: 'pointer' }} onClick={() => navigate(`/assignees/${file.assignees[0].id}`)}>
                                <AvatarStack assignees={file.assignees} size={24} />
                              </div>
                              {file.assignees.length === 1 && (
                                <span style={{ fontSize: 12, cursor: 'pointer' }} onClick={() => navigate(`/assignees/${file.assignees[0].id}`)}>
                                  {file.assignees[0].name}
                                </span>
                              )}
                              {file.assignees.length > 1 && (
                                <span style={{ fontSize: 12, color: 'var(--slate-500)' }}>{file.assignees.length} people</span>
                              )}
                            </>
                          )
                        }
                      </div>
                    </td>

                    {/* Projects */}
                    <td>
                      {file.projects.length === 0 ? (
                        <span style={{ color: 'var(--slate-300)', fontSize: 12 }}>—</span>
                      ) : (
                        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                          {file.projects.map(p => (
                            <span key={p.id} onClick={() => navigate(`/projects/${p.id}`)} title={`Go to ${p.name}`}
                              style={{
                                display: 'inline-flex', alignItems: 'center', gap: 4,
                                padding: '2px 9px', borderRadius: 20,
                                background: 'var(--slate-100)', color: 'var(--slate-700)',
                                border: '1px solid var(--slate-200)',
                                fontSize: 11, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
                              }}>
                              {p.emoji} {p.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>

                    {/* Context */}
                    <td style={{ fontSize: 12, color: 'var(--slate-500)', whiteSpace: 'nowrap' }}>
                      {file.context}
                    </td>

                    {/* Source */}
                    <td style={{ fontSize: 12, color: 'var(--slate-500)', whiteSpace: 'nowrap' }}>
                      {file.source || <span style={{ color: 'var(--slate-300)' }}>—</span>}
                    </td>

                    {/* 3-dot menu */}
                    <td style={{ position: 'relative', textAlign: 'right' }} onClick={e => e.stopPropagation()}>
                      {renderMenu(file)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {sorted.length > 0 && (
            <Pagination
              total={sorted.length}
              page={page}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          )}
        </div>
      </div>

      {/* ── Edit File Modal ── */}
      {editingFile && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onMouseDown={e => { if (e.target === e.currentTarget) setEditingFile(null) }}>
          <div style={{ background: 'var(--white)', borderRadius: 12, width: 480, maxWidth: '95vw', boxShadow: 'var(--shadow-xl)', padding: '28px 28px 24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
              <span style={{ fontWeight: 700, fontSize: 17 }}>Edit File</span>
              <button onClick={() => setEditingFile(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--slate-400)', padding: 4 }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <form onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--slate-500)', marginBottom: 5, letterSpacing: '.05em', textTransform: 'uppercase' }}>File Name *</label>
                <input autoFocus value={editForm.name} onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--slate-200)', borderRadius: 6, fontSize: 14, outline: 'none', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--slate-500)', marginBottom: 5, letterSpacing: '.05em', textTransform: 'uppercase' }}>Context</label>
                <select value={editForm.context} onChange={e => setEditForm(f => ({ ...f, context: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--slate-200)', borderRadius: 6, fontSize: 14, outline: 'none', boxSizing: 'border-box', background: 'white' }}>
                  {FILE_CONTEXTS.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--slate-500)', marginBottom: 5, letterSpacing: '.05em', textTransform: 'uppercase' }}>Description</label>
                <input value={editForm.description} onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--slate-200)', borderRadius: 6, fontSize: 14, outline: 'none', boxSizing: 'border-box' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--slate-500)', marginBottom: 5, letterSpacing: '.05em', textTransform: 'uppercase' }}>Link (URL)</label>
                <input value={editForm.link} onChange={e => setEditForm(f => ({ ...f, link: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--slate-200)', borderRadius: 6, fontSize: 14, outline: 'none', boxSizing: 'border-box' }}
                  placeholder="https://…" />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--slate-500)', marginBottom: 5, letterSpacing: '.05em', textTransform: 'uppercase' }}>Assignees</label>
                  <MultiSelect options={data.assignees.map(a => ({ id: a.id, label: a.name }))}
                    value={editForm.assignee_ids} onChange={ids => setEditForm(f => ({ ...f, assignee_ids: ids }))} placeholder="— Unassigned —" />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--slate-500)', marginBottom: 5, letterSpacing: '.05em', textTransform: 'uppercase' }}>Projects</label>
                  <MultiSelect options={data.projects.map(p => ({ id: p.id, label: p.name, prefix: p.emoji }))}
                    value={editForm.project_ids} onChange={ids => setEditForm(f => ({ ...f, project_ids: ids }))} placeholder="— None —" />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setEditingFile(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={!editForm.name.trim() || editSaving}>
                  {editSaving ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Bulk Assignees / Projects Modal ── */}
      {bulkField && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onMouseDown={e => { if (e.target === e.currentTarget && !bulkSaving) closeBulk() }}>
          <div style={{ background: 'var(--white)', borderRadius: 12, width: 440, maxWidth: '95vw', boxShadow: 'var(--shadow-xl)', padding: '28px 28px 24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ fontWeight: 700, fontSize: 17 }}>Change {bulkField === 'assignees' ? 'Assignees' : bulkField === 'projects' ? 'Projects' : 'Context'}</span>
              <button onClick={closeBulk} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--slate-400)', padding: 4 }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <p style={{ fontSize: 13, color: 'var(--slate-500)', margin: '0 0 18px' }}>
              Applies to {bulkTarget ? 'this file' : `${selected.size} selected file${selected.size === 1 ? '' : 's'}`}.
            </p>

            {bulkField === 'context' ? (
              <select className="form-input" value={bulkContext} onChange={e => setBulkContext(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--slate-200)', borderRadius: 6, fontSize: 14, background: 'white' }}>
                {FILE_CONTEXTS.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            ) : (<>
            <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
              {[
                { id: 'add',     label: 'Add' },
                { id: 'replace', label: 'Replace' },
                { id: 'remove',  label: 'Remove' },
              ].map(m => (
                <button key={m.id} type="button"
                  className={`btn btn-sm ${bulkMode === m.id ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setBulkMode(m.id)}>
                  {m.label}
                </button>
              ))}
            </div>
            <div style={{ fontSize: 12, color: 'var(--slate-500)', marginBottom: 8 }}>
              {bulkMode === 'add'     && 'Selected items are added; existing ones are kept.'}
              {bulkMode === 'replace' && 'Existing items are replaced with the selection. Leave empty to clear all.'}
              {bulkMode === 'remove'  && 'Selected items are removed from these files.'}
            </div>

            {bulkField === 'assignees' ? (
              <MultiSelect options={data.assignees.map(a => ({ id: a.id, label: a.name }))}
                value={bulkIds} onChange={setBulkIds} placeholder="Select assignees…" />
            ) : (
              <MultiSelect options={data.projects.map(p => ({ id: p.id, label: p.name, prefix: p.emoji }))}
                value={bulkIds} onChange={setBulkIds} placeholder="Select projects…" />
            )}
            </>)}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 22 }}>
              <button type="button" className="btn btn-secondary" onClick={closeBulk} disabled={bulkSaving}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={bulkField === 'context' ? handleBulkContextSave : handleBulkSave}
                disabled={bulkSaving || (bulkField !== 'context' && bulkMode !== 'replace' && bulkIds.length === 0)}>
                {bulkSaving ? 'Saving…' : 'Apply'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Delete Confirmation ── */}
      {confirmDeleteId && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onMouseDown={e => { if (e.target === e.currentTarget) setConfirmDeleteId(null) }}>
          <div style={{ background: 'var(--white)', borderRadius: 12, width: 380, maxWidth: '95vw', boxShadow: 'var(--shadow-xl)', padding: '28px 28px 24px' }}>
            <div style={{ fontWeight: 700, fontSize: 17, marginBottom: 10 }}>Delete File</div>
            <p style={{ fontSize: 14, color: 'var(--slate-600)', marginBottom: 24 }}>
              Are you sure you want to delete <strong>{files.find(f => f.id === confirmDeleteId)?.name}</strong>? This cannot be undone.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button className="btn btn-secondary" onClick={() => setConfirmDeleteId(null)}>Cancel</button>
              <button className="btn" style={{ background: '#ef4444', color: '#fff', border: 'none' }} onClick={handleDelete}>Delete</button>
            </div>
          </div>
        </div>
      )}

      {/* ── New File Modal ── */}
      {showModal && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onMouseDown={e => { if (e.target === e.currentTarget) { setShowModal(false); setForm(EMPTY_FORM) } }}
        >
          <div style={{ background: 'var(--white)', borderRadius: 12, width: 480, maxWidth: '95vw', boxShadow: 'var(--shadow-xl)', padding: '28px 28px 24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
              <span style={{ fontWeight: 700, fontSize: 17 }}>New File</span>
              <button onClick={() => { setShowModal(false); setForm(EMPTY_FORM) }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--slate-400)', padding: 4 }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>

            <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--slate-500)', marginBottom: 5, letterSpacing: '.05em', textTransform: 'uppercase' }}>File Name *</label>
                <input autoFocus value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--slate-200)', borderRadius: 6, fontSize: 14, outline: 'none', boxSizing: 'border-box' }}
                  placeholder="Enter file name" />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--slate-500)', marginBottom: 5, letterSpacing: '.05em', textTransform: 'uppercase' }}>Context</label>
                <select value={form.context} onChange={e => setForm(f => ({ ...f, context: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--slate-200)', borderRadius: 6, fontSize: 14, outline: 'none', boxSizing: 'border-box', background: 'white' }}>
                  {FILE_CONTEXTS.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--slate-500)', marginBottom: 5, letterSpacing: '.05em', textTransform: 'uppercase' }}>Description</label>
                <input value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--slate-200)', borderRadius: 6, fontSize: 14, outline: 'none', boxSizing: 'border-box' }}
                  placeholder="Optional description" />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--slate-500)', marginBottom: 5, letterSpacing: '.05em', textTransform: 'uppercase' }}>Link (URL)</label>
                <input value={form.link} onChange={e => setForm(f => ({ ...f, link: e.target.value }))}
                  style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--slate-200)', borderRadius: 6, fontSize: 14, outline: 'none', boxSizing: 'border-box' }}
                  placeholder="https://…" />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--slate-500)', marginBottom: 5, letterSpacing: '.05em', textTransform: 'uppercase' }}>Assignees</label>
                  <MultiSelect options={data.assignees.map(a => ({ id: a.id, label: a.name }))}
                    value={form.assignee_ids} onChange={ids => setForm(f => ({ ...f, assignee_ids: ids }))} placeholder="— Unassigned —" />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--slate-500)', marginBottom: 5, letterSpacing: '.05em', textTransform: 'uppercase' }}>Projects</label>
                  <MultiSelect options={data.projects.map(p => ({ id: p.id, label: p.name, prefix: p.emoji }))}
                    value={form.project_ids} onChange={ids => setForm(f => ({ ...f, project_ids: ids }))} placeholder="— None —" />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
                <button type="button" className="btn btn-secondary" onClick={() => { setShowModal(false); setForm(EMPTY_FORM) }}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={!form.name.trim() || saving}>
                  {saving ? 'Creating…' : 'Create File'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
