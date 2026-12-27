import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createAuthBudget } from './authBudget.js';

export function publicUser(user) {
  return { id: String(user._id), email: user.email, name: user.name, role: user.role };
}

export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}
export function validEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
export function validPassword(password) {
  return typeof password === 'string' && password.length >= 8 && Buffer.byteLength(password) <= 72;
}

export function createAuthService({ User, secret }) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) {
    throw new Error('JWT_SECRET must contain at least 32 bytes. Generate a random secret privately.');
  }
  const tokenOptions = { algorithm: 'HS256', issuer: 'krikbuzz', audience: 'krikbuzz-api', expiresIn: '7d' };
  // Compare unknown accounts against a dummy hash to reduce account timing leaks.
  const dummyHash = bcrypt.hash('unused-dummy-password', 10);
  const budget = createAuthBudget();
  function issue(user) {
    return { token: jwt.sign({}, secret, { ...tokenOptions, subject: String(user._id) }), user: publicUser(user) };
  }
  async function signup(input) {
    const email = normalizeEmail(input?.email);
    const name = typeof input?.name === 'string' ? input.name.trim() : '';
    if (!validEmail(email) || !validPassword(input?.password) || !name || name.length > 60) {
      throw Object.assign(new Error('Provide a valid email, name (1-60 characters), and password (8-72 bytes).'), { status: 400 });
    }
    const passwordHash = await bcrypt.hash(input.password, 10);
    try {
      // Deliberately ignore role and every other client-supplied field.
      return issue(await User.create({ email, name, passwordHash, role: 'fan' }));
    } catch (err) {
      if (err.code === 11000) throw Object.assign(new Error('Email already registered.'), { status: 409 });
      throw err;
    }
  }
  async function login(input) {
    const email = normalizeEmail(input?.email);
    if (!validEmail(email) || !validPassword(input?.password)) {
      throw Object.assign(new Error('Invalid email or password.'), { status: 401 });
    }
    const user = await User.findOne({ email }).select('+passwordHash');
    const valid = await bcrypt.compare(input.password, user?.passwordHash || await dummyHash);
    if (!user || !valid) throw Object.assign(new Error('Invalid email or password.'), { status: 401 });
    return issue(user);
  }
  async function requireAuth(req, res, next) {
    const match = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization || '');
    if (!match) return res.status(401).json({ error: 'Bearer token required.' });
    let claims;
    try {
      claims = jwt.verify(match[1], secret, { algorithms: ['HS256'], issuer: 'krikbuzz', audience: 'krikbuzz-api' });
      if (typeof claims.sub !== 'string' || !/^[a-f0-9]{24}$/i.test(claims.sub)) throw new Error('Invalid subject');
    } catch { return res.status(401).json({ error: 'Invalid or expired token.' }); }
    try {
      // Database role is authoritative, not a client field or stale token claim.
      const user = await User.findById(claims.sub);
      if (!user) return res.status(401).json({ error: 'Account not found.' });
      req.user = publicUser(user);
      return next();
    } catch (err) { return next(err); }
  }
  function requireAdmin(req, res, next) {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Admin role required.' });
    return next();
  }
  async function seedAdmin(emailInput, password) {
    if (!emailInput && !password) return;
    const email = normalizeEmail(emailInput);
    if (!validEmail(email) || !validPassword(password)) throw new Error('Invalid ADMIN_EMAIL or ADMIN_PASSWORD.');
    const existing = await User.findOne({ email });
    if (existing) {
      if (existing.role !== 'admin') throw new Error('ADMIN_EMAIL belongs to a fan. Choose a new private admin email.');
      return; // Never silently elevate a fan or reset an existing admin password.
    }
    await User.create({ email, name: 'Match admin', passwordHash: await bcrypt.hash(password, 10), role: 'admin' });
  }
  return {
    signup: input => budget.run(() => signup(input)),
    login: input => budget.run(() => login(input)),
    requireAuth, requireAdmin, seedAdmin,
  };
}
