const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');

const app = express();
app.use(express.json());
app.use(cors()); // A02: Wildcard CORS (intentional)

// A02: Missing X-Frame-Options and CSP (intentional)
// app.use(helmet()); // Not using helmet to keep the misconfiguration

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false } // Required for Render PostgreSQL
});

// Initialize database with test data
async function initDb() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        email TEXT NOT NULL,
        role TEXT DEFAULT 'user'
      );
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS orders (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        item TEXT NOT NULL,
        price DECIMAL(10, 2) NOT NULL
      );
    `);

    // Seed data (only if empty)
    const res = await pool.query('SELECT COUNT(*) FROM users');
    if (parseInt(res.rows[0].count) === 0) {
      // Password is plaintext for simplicity (A04: Cryptographic Failure)
      await pool.query(`
        INSERT INTO users (username, password, email, role) VALUES
        ('admin', 'admin123', 'admin@example.com', 'admin'),
        ('alice', 'password123', 'alice@example.com', 'user'),
        ('bob', 'password456', 'bob@example.com', 'user');
      `);
      await pool.query(`
        INSERT INTO orders (user_id, item, price) VALUES
        (2, 'Laptop', 999.99),
        (2, 'Mouse', 19.99),
        (3, 'Keyboard', 49.99);
      `);
    }
  } catch (err) {
    console.error('DB Init Error:', err);
  }
}
initDb();

// Dummy login endpoint (returns a simple token)
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  try {
    const result = await pool.query('SELECT * FROM users WHERE username = $1 AND password = $2', [username, password]);
    if (result.rows.length > 0) {
      const user = result.rows[0];
      // Insecure token (just base64 encoded ID, A02/A07)
      const token = Buffer.from(`user:${user.id}`).toString('base64');
      res.json({ token, role: user.role });
    } else {
      res.status(401).json({ error: 'Invalid credentials' });
    }
  } catch (err) {
    res.status(500).json({ error: err.message }); // A10: Error Disclosure
  }
});

// A01: IDOR - Fetch ANY user's orders by ID without checking ownership
app.get('/api/orders/:userId', async (req, res) => {
  const userId = req.params.userId;
  try {
    const result = await pool.query('SELECT * FROM orders WHERE user_id = $1', [userId]);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message }); // A10: Error Disclosure
  }
});

// A01: BAC - Admin dashboard accessible to ANY authenticated user
app.get('/api/admin/dashboard', async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) return res.status(401).json({ error: 'Missing token' });

  try {
    // Token is base64 "user:ID"
    const decoded = Buffer.from(authHeader.split(' ')[1], 'base64').toString();
    const userId = decoded.split(':')[1];
    
    const userRes = await pool.query('SELECT role FROM users WHERE id = $1', [userId]);
    if (userRes.rows.length === 0) return res.status(401).json({ error: 'Invalid token' });

    // VULNERABILITY: No check if userRes.rows[0].role === 'admin'
    const totalOrders = await pool.query('SELECT COUNT(*) FROM orders');
    res.json({ 
      message: 'Welcome to Admin Dashboard',
      totalOrders: totalOrders.rows[0].count,
      sensitiveData: 'System configuration: DEBUG=true'
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// A01: BAC - User profile update allows changing ANY user's email (Mass Assignment)
app.put('/api/users/:userId/email', async (req, res) => {
  const targetUserId = req.params.userId;
  const { email } = req.body;
  try {
    await pool.query('UPDATE users SET email = $1 WHERE id = $2', [email, targetUserId]);
    res.json({ success: true, message: 'Email updated' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// A10: Exceptional Condition - Crashes on malformed JSON
app.post('/api/process', (req, res) => {
  // Intentionally broken logic to cause an error if 'data' is missing
  const result = req.body.data.length; 
  res.json({ length: result });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Vulnerable API listening on port ${PORT}`);
});