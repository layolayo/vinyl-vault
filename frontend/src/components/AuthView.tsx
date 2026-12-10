import { FormEvent, useState } from 'react'
import { Disc3 } from 'lucide-react'
import { api } from '../api'
import type { Currency, User } from '../types'

interface Props {
  onSuccess: (user: User) => void
  initialResetToken?: string | null
  onResetComplete?: () => void
}

export function AuthView({ onSuccess, initialResetToken, onResetComplete }: Props) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset'>(
    initialResetToken ? 'reset' : 'login'
  )
  const [email, setEmail] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [currency, setCurrency] = useState<Currency>('GBP')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setInfo(null)
    setLoading(true)
    try {
      if (mode === 'login') {
        const res = await api.login({ email, password })
        onSuccess(res.user)
      } else if (mode === 'register') {
        if (password !== confirmPassword) {
          setError('Passwords do not match')
          setLoading(false)
          return
        }
        const res = await api.register({ email, username, password, currency })
        onSuccess(res.user)
      } else if (mode === 'forgot') {
        const res = await api.forgotPassword(email)
        setInfo(res.message || 'If an account exists for that email, a reset link has been sent.')
      } else if (mode === 'reset') {
        if (password !== confirmPassword) {
          setError('Passwords do not match')
          setLoading(false)
          return
        }
        await api.resetPassword(initialResetToken || '', password)
        setInfo('Password updated! You can now sign in with your new password.')
        setPassword('')
        setConfirmPassword('')
        setMode('login')
        onResetComplete?.()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <div className="brand-icon" style={{ width: 52, height: 52, borderRadius: 16 }}>
            <Disc3 size={30} />
          </div>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 800, letterSpacing: '-0.03em' }}>VinylVault</h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem', textAlign: 'center' }}>
            Catalog your vinyl, CDs &amp; tapes with live barcode scanning, Discogs valuation, and profit/loss tracking.
          </p>
        </div>

        {(mode === 'login' || mode === 'register') && (
          <div className="tabs">
            <button
              type="button"
              className={`tab-btn ${mode === 'login' ? 'active' : ''}`}
              onClick={() => {
                setMode('login')
                setError(null)
                setInfo(null)
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`tab-btn ${mode === 'register' ? 'active' : ''}`}
              onClick={() => {
                setMode('register')
                setError(null)
                setInfo(null)
              }}
            >
              Create Account
            </button>
          </div>
        )}

        {mode === 'forgot' && (
          <div>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 4 }}>Forgot Password</h2>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              Enter your email address and we&apos;ll send you a link to reset your password.
            </p>
          </div>
        )}

        {mode === 'reset' && (
          <div>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 4 }}>Choose New Password</h2>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              Enter your new password below (at least 8 characters).
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {mode !== 'reset' && (
            <div className="field">
              <label>Email</label>
              <input
                className="input"
                type="email"
                required
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          )}

          {mode === 'register' && (
            <>
              <div className="field">
                <label>Display Name</label>
                <input
                  className="input"
                  type="text"
                  required
                  placeholder="CrateDigger"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>

              <div className="field">
                <label>Preferred Currency</label>
                <select
                  className="select"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as Currency)}
                >
                  <option value="GBP">GBP (£)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                </select>
              </div>
            </>
          )}

          {mode !== 'forgot' && (
            <div className="field">
              <label>{mode === 'reset' ? 'New Password' : 'Password'}</label>
              <input
                className="input"
                type="password"
                required
                minLength={8}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder="At least 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          )}

          {(mode === 'register' || mode === 'reset') && (
            <div className="field">
              <label>{mode === 'reset' ? 'Confirm New Password' : 'Confirm Password'}</label>
              <input
                className="input"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="Re-enter password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
          )}

          {info && (
            <div
              style={{
                background: 'var(--green-soft)',
                color: 'var(--green)',
                padding: '10px 12px',
                borderRadius: 10,
                fontSize: '0.86rem',
              }}
            >
              {info}
            </div>
          )}

          {error && (
            <div
              style={{
                background: 'var(--red-soft)',
                color: '#fca5a5',
                padding: '10px 12px',
                borderRadius: 10,
                fontSize: '0.86rem',
              }}
            >
              {error}
            </div>
          )}

          <button className="btn btn-primary" type="submit" disabled={loading} style={{ width: '100%', padding: 12 }}>
            {loading
              ? 'Please wait…'
              : mode === 'login'
              ? 'Sign In'
              : mode === 'register'
              ? 'Create Account'
              : mode === 'forgot'
              ? 'Send Reset Link'
              : 'Save New Password'}
          </button>

          {mode === 'login' && (
            <button
              type="button"
              style={{ color: 'var(--accent)', fontSize: '0.84rem', textAlign: 'center', marginTop: 2 }}
              onClick={() => {
                setMode('forgot')
                setError(null)
                setInfo(null)
              }}
            >
              Forgot your password?
            </button>
          )}

          {(mode === 'forgot' || mode === 'reset') && (
            <button
              type="button"
              style={{ color: 'var(--text-muted)', fontSize: '0.84rem', textAlign: 'center', marginTop: 2 }}
              onClick={() => {
                setMode('login')
                setError(null)
                setInfo(null)
                onResetComplete?.()
              }}
            >
              ← Back to Sign In
            </button>
          )}
        </form>
      </div>
    </div>
  )
}
