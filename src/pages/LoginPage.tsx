import { useState, FormEvent } from 'react'
import { toast } from 'sonner'
import { useAuthStore } from '../store/auth'

export function LoginPage() {
  const [email, setEmail] = useState('admin@sender.local')
  const [password, setPassword] = useState('admin123')
  const [loading, setLoading] = useState(false)
  const setSession = useAuthStore((s) => s.setSession)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      const session = await window.api.auth.login(email, password)
      if (!session) {
        toast.error('Invalid email or password')
      } else {
        setSession(session)
        toast.success(`Welcome, ${session.user.name || session.user.email}`)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{ display: 'grid', placeItems: 'center', height: '100vh' }}>
      <form className="card" style={{ width: 380 }} onSubmit={handleSubmit}>
        <h2 style={{ color: 'var(--primary)' }}>Sender CRM</h2>
        <p style={{ color: 'var(--muted)', fontSize: 13, marginBottom: 16 }}>
          CRM &amp; SMS Marketing Automation (Windows Desktop)
        </p>
        <div style={{ marginBottom: 12 }}>
          <label style={{ fontSize: 12, color: 'var(--muted)' }}>Email</label>
          <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" required />
        </div>
        <div style={{ marginBottom: 16 }}>
          <label style={{ fontSize: 12, color: 'var(--muted)' }}>Password</label>
          <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" required />
        </div>
        <button className="btn" style={{ width: '100%' }} disabled={loading}>
          {loading ? 'Signing in...' : 'Sign In'}
        </button>
        <p style={{ fontSize: 11, color: 'var(--muted)', marginTop: 12 }}>
          Default admin: admin@sender.local / admin123
        </p>
      </form>
    </div>
  )
}
