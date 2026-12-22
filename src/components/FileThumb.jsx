import { useState } from 'react'

// Short label + colour for the kind of link, shown as a badge on the icon
const KINDS = [
  [/docs\.google\.com\/document\//,     'DOC',   '#2563eb'],
  [/docs\.google\.com\/spreadsheets\//, 'SHEET', '#16a34a'],
  [/docs\.google\.com\/presentation\//, 'SLIDE', '#d97706'],
  [/docs\.google\.com\/forms\//,        'FORM',  '#7c3aed'],
  [/drive\.google\.com\//,              'DRIVE', '#475569'],
  [/mail\.google\.com\//,               'MAIL',  '#dc2626'],
]

// A picture taken from the link itself, where one can be worked out from the URL
function linkImage(link) {
  const yt = link.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/)|youtu\.be\/)([\w-]{11})/)
  if (yt) return `https://img.youtube.com/vi/${yt[1]}/mqdefault.jpg`
  if (/^https?:\/\/[^?#]+\.(png|jpe?g|gif|webp|svg)([?#]|$)/i.test(link)) return link
  return null
}

// Order: picture from the link → project photo → project emoji → generic icon
export default function FileThumb({ file, projects, height }) {
  const [failed, setFailed] = useState([])
  const linked = file.projects.map(p => projects.find(x => x.id === p.id) || p)
  const src = [linkImage(file.link), ...linked.map(p => p.photoUrl)]
    .find(u => u && !failed.includes(u))
  const emoji = linked[0]?.emoji
  const kind = KINDS.find(([re]) => re.test(file.link))

  return (
    <div style={{
      position: 'relative', height, width: '100%', borderRadius: 8, overflow: 'hidden',
      background: 'var(--slate-100)', display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      {src
        ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer"
            onError={() => setFailed(f => [...f, src])}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        : <span style={{ fontSize: height * 0.45 }}>{emoji || '📄'}</span>}
      {kind && (
        <span style={{
          position: 'absolute', left: 6, bottom: 6, padding: '1px 6px', borderRadius: 4,
          background: kind[2], color: '#fff', fontSize: 9, fontWeight: 700, letterSpacing: '.04em',
        }}>{kind[1]}</span>
      )}
    </div>
  )
}
