import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import type { User } from '../types';

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', email: '', password: '' });

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const path = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const result = await api<{ user: User }>(path, { method: 'POST', body: JSON.stringify(form) });
      setUser(result.user);
      navigate(result.user.role === 'admin' ? '/admin' : result.user.role === 'cashier' ? '/pos' : '/');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not sign in');
    }
  }

  return (
    <div className="wrap narrow">
      <h1>{mode === 'login' ? 'Login' : 'Create an account'}</h1>
      <p className="muted">Customers shop and track orders. Admin tools stay behind a separate role.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <form className="stack" onSubmit={onSubmit}>
        {mode === 'register' && (
          <label>Name<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
        )}
        <label>Email<input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required /></label>
        <label>Password<input type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} required minLength={mode === 'register' ? 8 : 1} /></label>
        <button className="btn" type="submit">{mode === 'login' ? 'Login' : 'Register'}</button>
      </form>
      {mode === 'login' ? (
        <p>New here? <Link to="/register">Create an account</Link> · <Link to="/forgot">Forgot password</Link></p>
      ) : (
        <p>Already registered? <Link to="/login">Login</Link></p>
      )}
      <p className="muted">There is no public admin signup.</p>
    </div>
  );
}
