import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const JWT_SECRET = () => process.env.JWT_SECRET || 'krikbuzz-dev-secret-change-in-prod';

export function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, name: user.name, role: user.role },
    JWT_SECRET(),
    { expiresIn: '7d' }
  );
}

export function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET());
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' });
  }
  const token = header.slice(7).trim();
  try {
    req.user = verifyToken(token);
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin role required' });
  }
  return next();
}

export function createAuthRouter(db) {
  const router = express.Router();

  router.post('/signup', (req, res) => {
    const { email, password, name } = req.body || {};
    if (!email || !password || !name) {
      return res.status(400).json({ error: 'email, password, and name are required' });
    }
    const normalizedEmail = String(email).trim().toLowerCase();
    if (String(password).length < 4) {
      return res.status(400).json({ error: 'password must be at least 4 characters' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
    if (existing) {
      return res.status(409).json({ error: 'Email already registered' });
    }

    const passwordHash = bcrypt.hashSync(String(password), 8);
    const now = new Date().toISOString();
    // Always assign 'fan' on public signup; admin accounts cannot be self-assigned.
    const result = db
      .prepare('INSERT INTO users (email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(normalizedEmail, passwordHash, String(name).trim(), 'fan', now);

    const user = {
      id: Number(result.lastInsertRowid),
      email: normalizedEmail,
      name: String(name).trim(),
      role: 'fan',
    };
    const token = signToken(user);
    return res.status(201).json({ token, user });
  });

  router.post('/login', (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'email and password are required' });
    }
    const normalizedEmail = String(email).trim().toLowerCase();
    const row = db
      .prepare('SELECT id, email, password_hash, name, role FROM users WHERE email = ?')
      .get(normalizedEmail);

    if (!row || !bcrypt.compareSync(String(password), row.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const user = {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
    };
    const token = signToken(user);
    return res.json({ token, user });
  });

  return router;
}
