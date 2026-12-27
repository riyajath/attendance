import { useState, type FormEvent } from 'react';
import { useAuth } from '../lib/auth-context';

export function LoginPage() {
  const { signIn, isOnline } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isOnline) {
      setError('Connection needed to sign in.');
      return;
    }
    if (!username.trim() || !password) {
      setError('Please enter your username and password.');
      return;
    }

    setSubmitting(true);
    try {
      await signIn(username.trim(), password);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Sign in failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-wrapper">
      <div className="login-card">
        <h1 className="page-title" style={{ marginBottom: 4 }}>
          Employee Attendance
        </h1>
        <p className="muted" style={{ marginTop: 0, marginBottom: 18 }}>
          Sign in with your USER account
        </p>

        {!isOnline && (
          <div className="banner banner-warn" role="alert">
            Connection needed to sign in.
          </div>
        )}

        {error && (
          <div className="banner banner-danger" role="alert">
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="login-username">Username</label>
            <input
              id="login-username"
              className="input"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div className="field" style={{ marginBottom: 16 }}>
            <label htmlFor="login-password">Password</label>
            <input
              id="login-password"
              className="input"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: '100%' }}
            disabled={submitting}
          >
            {submitting ? 'Signing in & loading data…' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
