import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';

export function ForgotPage() {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      await api('/api/auth/forgot', { method: 'POST', body: JSON.stringify({ email }) });
      setDone(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not start a reset');
    }
  }

  return (
    <div className="wrap auth">
      <h1>Forgot password</h1>
      {done ? (
        <p>If that email is registered, a reset link is on its way. The link expires in one hour.</p>
      ) : (
        <form className="stack" onSubmit={onSubmit}>
          {error && <p className="error" role="alert">{error}</p>}
          <label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" /></label>
          <button className="btn" type="submit">Send reset link</button>
        </form>
      )}
      <p><Link to="/login">Back to login</Link></p>
    </div>
  );
}

export function ResetPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      await api('/api/auth/reset', { method: 'POST', body: JSON.stringify({ token, password }) });
      setDone(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not reset the password');
    }
  }

  return (
    <div className="wrap auth">
      <h1>Choose a new password</h1>
      {done ? (
        <p>Your password was updated. <Link to="/login">Login</Link></p>
      ) : (
        <form className="stack" onSubmit={onSubmit}>
          {error && <p className="error" role="alert">{error}</p>}
          {!token && <p className="error" role="alert">This reset link is missing its token.</p>}
          <label>New password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} autoComplete="new-password" /></label>
          <button className="btn" type="submit" disabled={!token}>Save password</button>
        </form>
      )}
    </div>
  );
}
