import { useState } from 'react';
import Chat from './Chat'; 
import './App.css';

function App() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLogin, setIsLogin] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [hasToken, setHasToken] = useState(!!localStorage.getItem('token'));
  if (hasToken) {
    return (
      <div>
        <button 
          onClick={() => {
            localStorage.removeItem('token'); 
            setHasToken(false); 
          }}
          style={{ marginBottom: '20px', backgroundColor: 'red', color: 'white', padding: '5px 10px', border: 'none', borderRadius: '5px', cursor: 'pointer' }}
        >
          Deconectare
        </button>
        <Chat />
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage('');
    setError('');

    const endpoint = isLogin ? '/api/login' : '/api/register';
    const url = `http://localhost:3000${endpoint}`;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.error || 'A apărut o eroare.');
        return;
      }

      if (isLogin) {
        localStorage.setItem('token', data.token);
        setHasToken(true); 
      } else {
        setMessage('Cont creat cu succes! Te poți loga.');
        setIsLogin(true);
        setPassword('');
      }
    } catch (err) {
      console.error(err);
      setError('Eroare de conexiune la server.');
    }
  };
 return (
    <div className="app-container">
      <h1>{isLogin ? 'Autentificare' : 'Creare Cont'}</h1>
      <form onSubmit={handleSubmit}>
        <div>
          <label>Email: </label>
          <input 
            type="email" 
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required 
          />
        </div>
        <div>
          <label>Parolă: </label>
          <input 
            type="password" 
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required 
          />
        </div>
        <button type="submit">
          {isLogin ? 'Intră în cont' : 'Înregistrează-te'}
        </button>
      </form>
      {/* Zona unde afișăm mesajele către utilizator */}
      {error && <p style={{ color: 'red', fontWeight: 'bold' }}>{error}</p>}
      {message && <p style={{ color: 'green', fontWeight: 'bold' }}>{message}</p>}
      <p>
        {isLogin ? 'Nu ai cont? ' : 'Ai deja cont? '}
        <span 
          style={{ color: 'blue', cursor: 'pointer', textDecoration: 'underline' }}
          onClick={() => {
            setIsLogin(!isLogin);
            setError('');
            setMessage('');
          }}
        >
          {isLogin ? 'Înregistrează-te aici' : 'Loghează-te aici'}
        </span>
      </p>
    </div>
  );
}

export default App;