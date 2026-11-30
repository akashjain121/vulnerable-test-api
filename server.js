const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');

const app = express();
app.use(express.json());
app.use(cors()); 

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Initialize Database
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

    const res = await pool.query('SELECT COUNT(*) FROM users');
    if (parseInt(res.rows[0].count) === 0) {
      await pool.query(`
        INSERT INTO users (username, password, email, role) VALUES
        ('admin', 'admin123', 'admin@example.com', 'admin'),
        ('alice', 'password123', 'alice@example.com', 'user'),
        ('bob', 'password456', 'bob@example.com', 'user');
      `);
      await pool.query(`
        INSERT INTO orders (user_id, item, price) VALUES
        (2, 'MacBook Pro', 1999.99),
        (2, 'Noise Cancelling Headphones', 299.99),
        (3, 'Mechanical Keyboard', 149.99);
      `);
    }
  } catch (err) {
    console.error('DB Init Error:', err);
  }
}
initDb();

// ==========================================
// FRONTEND UI (HTML/CSS/JS)
// ==========================================
app.get('/', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>VulnShop - Login</title>
      <style>
        body { font-family: Arial, sans-serif; background: #f4f4f9; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; }
        .card { background: white; padding: 30px; border-radius: 8px; box-shadow: 0 4px 8px rgba(0,0,0,0.1); width: 300px; }
        h2 { text-align: center; color: #333; }
        input { width: 100%; padding: 10px; margin: 10px 0; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box; }
        button { width: 100%; padding: 10px; background: #28a745; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 16px; }
        button:hover { background: #218838; }
        #error { color: red; text-align: center; font-size: 14px; display: none; }
      </style>
    </head>
    <body>
      <div class="card">
        <h2>VulnShop Login</h2>
        <div id="error"></div>
        <input type="text" id="username" placeholder="Username (alice or bob)" value="alice">
        <input type="password" id="password" placeholder="Password" value="password123">
        <button onclick="login()">Login</button>
      </div>
      <script>
        async function login() {
          const u = document.getElementById('username').value;
          const p = document.getElementById('password').value;
          const res = await fetch('/api/login', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({username: u, password: p})
          });
          const data = await res.json();
          if (res.ok) {
            localStorage.setItem('token', data.token);
            localStorage.setItem('role', data.role);
            // VULNERABILITY: Storing ID in local storage for easy manipulation
            localStorage.setItem('userId', atob(data.token).split(':')[1]);
            window.location.href = '/dashboard';
          } else {
            document.getElementById('error').style.display = 'block';
            document.getElementById('error').innerText = data.error;
          }
        }
      </script>
    </body>
    </html>
  `);
});

app.get('/dashboard', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>VulnShop - Dashboard</title>
      <style>
        body { font-family: Arial, sans-serif; background: #f4f4f9; margin: 0; padding: 20px; }
        .container { max-width: 800px; margin: auto; background: white; padding: 20px; border-radius: 8px; box-shadow: 0 4px 8px rgba(0,0,0,0.1); }
        .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #eee; padding-bottom: 10px; margin-bottom: 20px; }
        .order { background: #f9f9f9; padding: 15px; margin-bottom: 10px; border-left: 4px solid #28a745; }
        .admin-btn { background: #dc3545; color: white; padding: 10px; text-decoration: none; border-radius: 4px; }
        input, button { padding: 8px; margin-top: 10px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h2>Welcome to your Dashboard</h2>
          <a href="/" onclick="localStorage.clear()">Logout</a>
        </div>
        
        <h3>Your Orders:</h3>
        <div id="orders">Loading...</div>

        <h3 style="margin-top: 30px;">Update Email</h3>
        <input type="text" id="newEmail" placeholder="New Email" value="new@test.com">
        <button onclick="updateEmail()">Update Email</button>

        <h3 style="margin-top: 30px;">Admin Panel</h3>
        <a href="/admin" class="admin-btn">Go to Admin Dashboard</a>
      </div>

      <script>
        const token = localStorage.getItem('token');
        const userId = localStorage.getItem('userId');

        // Fetch orders
        async function loadOrders() {
          const res = await fetch('/api/orders/' + userId, {
            headers: {'Authorization': 'Bearer ' + token}
          });
          const orders = await res.json();
          document.getElementById('orders').innerHTML = orders.map(o => 
            \`<div class="order"><b>\${o.item}</b> - $\${o.price}</div>\`
          ).join('');
        }

        // Update email (VULNERABLE: Mass Assignment / BAC)
        async function updateEmail() {
          const email = document.getElementById('newEmail').value;
          const res = await fetch('/api/users/' + userId + '/email', {
            method: 'PUT',
            headers: {'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'},
            body: JSON.stringify({email: email})
          });
          const data = await res.json();
          alert(data.message || data.error);
        }

        loadOrders();
      </script>
    </body>
    </html>
  `);
});

app.get('/admin', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head><title>Admin Panel</title></head>
    <body style="font-family: Arial; padding: 20px;">
      <h1 style="color: red;">Admin Dashboard</h1>
      <div id="data">Loading...</div>
      <script>
        const token = localStorage.getItem('token');
        fetch('/api/admin/dashboard', {headers: {'Authorization': 'Bearer ' + token}})
          .then(res => res.json())
          .then(data => {
             document.getElementById('data').innerHTML = '<pre>' + JSON.stringify(data, null, 2) + '</pre>';
          });
      </script>
    </body>
    </html>
  `);
});

// ==========================================
// BACKEND API (VULNERABLE ENDPOINTS)
// ==========================================

app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  try {
    const result = await pool.query('SELECT * FROM users WHERE username = $1 AND password = $2', [username, password]);
    if (result.rows.length > 0) {
      const user = result.rows[0];
      const token = Buffer.from(`user:${user.id}`).toString('base64');
      res.json({ token, role: user.role });
    } else {
      res.status(401).json({ error: 'Invalid credentials' });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// A01: IDOR - No ownership check
app.get('/api/orders/:userId', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM orders WHERE user_id = $1', [req.params.userId]);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// A01: BAC - Missing Admin Role check
app.get('/api/admin/dashboard', async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) return res.status(401).json({ error: 'Missing token' });
  try {
    const userId = Buffer.from(authHeader.split(' ')[1], 'base64').toString().split(':')[1];
    const userRes = await pool.query('SELECT role FROM users WHERE id = $1', [userId]);
    if (userRes.rows.length === 0) return res.status(401).json({ error: 'Invalid token' });
    // VULNERABILITY: No check if role === 'admin'
    const totalOrders = await pool.query('SELECT COUNT(*) FROM orders');
    res.json({ message: 'Admin Access Granted', totalOrders: totalOrders.rows[0].count, secret: 'DB_PASSWORD=supersecret' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// A01: BAC - Change any user's email
app.put('/api/users/:userId/email', async (req, res) => {
  try {
    await pool.query('UPDATE users SET email = $1 WHERE id = $2', [req.body.email, req.params.userId]);
    res.json({ success: true, message: 'Email updated successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// A10: Error Disclosure
app.post('/api/process', (req, res) => {
  const result = req.body.data.length; // Crash if 'data' is missing
  res.json({ length: result });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => { console.log(`Server running on port ${PORT}`); });
